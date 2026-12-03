import type { OpenCode as Client } from "@opencode/client";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import { candidateSchema, text } from "../lib/contracts";
import { pool } from "../lib/db";
import type { PipelineVersions } from "../lib/server/batches";
import { digest, first, transaction } from "../lib/server/db";
import { evaluate, saveDecision } from "../lib/server/filter";
import { searchMaterial } from "../lib/server/materials";
import { createServer } from "node:http";

export const toolInputs = {
  check_duplicate: z.strictObject({
    candidate: candidateSchema,
    acceptedInTurn: z.array(candidateSchema).max(19),
  }),
  check_negative_reason: z.strictObject({ candidate: candidateSchema }),
  search_material: z.strictObject({ name: text(120) }),
};
export type ToolName = keyof typeof toolInputs;
type Active = {
  batchId: string;
  epoch: number;
  versions: PipelineVersions;
  signal: AbortSignal;
  calls: Map<string, Promise<unknown>>;
};
const active = new Map<string, Active>();
type IdleSession = {
  id: string;
  epoch: number;
  timer: ReturnType<typeof setTimeout>;
};
const idleSessions = new Map<string, IdleSession>();
let client: ReturnType<typeof Client.make> | undefined;

export async function configureOpenCode() {
  const { stdout } = await promisify(execFile)(
    process.env.OPENCODE_BIN ?? "opencode",
    ["--version"],
    { timeout: 5000 },
  );
  if (!/^opencode v?2\.4\.3$|^2\.4\.3$/.test(stdout.trim()))
    throw new Error("OpenCode CLI must be v2.4.3");
  if (
    !process.env.OPENCODE_TOOL_SECRET ||
    process.env.OPENCODE_TOOL_SECRET.length < 32
  )
    throw new Error("OPENCODE_TOOL_SECRET requires 32 characters");
  if (!process.env.OPENCODE_WORKDIR)
    throw new Error("OPENCODE_WORKDIR is required");
  const { OpenCode } = await import("@opencode/client");
  const url = new URL(process.env.OPENCODE_URL ?? "http://127.0.0.1:4096");
  if (url.hostname !== "127.0.0.1" || url.protocol !== "http:")
    throw new Error("OpenCode must use a loopback HTTP server");
  client = OpenCode.make({
    baseUrl: url.origin,
    ...(process.env.OPENCODE_AUTHORIZATION
      ? { headers: { Authorization: process.env.OPENCODE_AUTHORIZATION } }
      : {}),
  });
  const server = createServer(async (req, res) => {
    try {
      const secret = process.env.OPENCODE_TOOL_SECRET;
      const auth = req.headers.authorization;
      if (
        req.method !== "POST" ||
        !secret ||
        !auth ||
        !constantTimeEqual(auth, "Bearer " + secret)
      ) {
        res.writeHead(403).end();
        return;
      }
      const name = req.url?.slice(1) as ToolName;
      if (!Object.hasOwn(toolInputs, name)) {
        res.writeHead(404).end();
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 256 * 1024) {
          res.writeHead(413).end();
          return;
        }
        chunks.push(chunk);
      }
      const data = z
        .strictObject({
          sessionId: z.string().max(160),
          callId: z.string().max(160),
          input: z.unknown(),
        })
        .parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      const context = active.get(data.sessionId);
      if (!context || context.signal.aborted) {
        res.writeHead(404).end();
        return;
      }
      const key = name + ":" + data.callId;
      if (!context.calls.has(key)) {
        if (context.calls.size >= 240) {
          res.writeHead(429).end();
          return;
        }
        context.calls.set(
          key,
          handleTool(
            name,
            data.input,
            context,
            digest(data.sessionId + ":" + key),
          ),
        );
      }
      const result = await context.calls.get(key);
      res
        .writeHead(200, { "Content-Type": "application/json" })
        .end(JSON.stringify(result));
    } catch {
      res.writeHead(422).end();
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(
      Number(process.env.OPENCODE_TOOL_PORT ?? 4097),
      "127.0.0.1",
      resolve,
    );
  });
  return server;
}
import { timingSafeEqual } from "node:crypto";
function constantTimeEqual(left: string, right: string) {
  return timingSafeEqual(
    Buffer.from(digest(left), "hex"),
    Buffer.from(digest(right), "hex"),
  );
}
async function handleTool(
  name: ToolName,
  input: unknown,
  context: Active,
  key: string,
) {
  if (name === "search_material")
    return searchMaterial(pool, toolInputs.search_material.parse(input).name);
  const duplicate = name === "check_duplicate";
  const parsed = duplicate
    ? toolInputs.check_duplicate.parse(input)
    : toolInputs.check_negative_reason.parse(input);
  const accepted =
    "acceptedInTurn" in parsed
      ? (parsed.acceptedInTurn as (typeof parsed.candidate)[])
      : [];
  const { rows } = duplicate
    ? await pool.query<{ candidate: typeof parsed.candidate }>(
        `select i.candidate from batch_items i
 left join tasks t on t.batch_id=i.batch_id and t.batch_seq=i.seq where i.batch_id=$1 and i.candidate is not null and t.id is null order by i.seq`,
        [context.batchId],
      )
    : { rows: [] };
  const decision = await evaluate(
    pool,
    duplicate ? "duplicate" : "negative_reason",
    parsed.candidate,
    context.versions,
    null,
    {
      batchId: context.batchId,
      ephemeral: [...rows.map((row) => row.candidate), ...accepted],
    },
    context.signal,
  );
  const decisionId = await transaction(async (db) => {
    await first(
      db,
      "select 1 from batches where id=$1 and run_epoch=$2 and status='generating' for share",
      [context.batchId, context.epoch],
    );
    return saveDecision(
      db,
      context.batchId,
      null,
      null,
      "loop:" + key,
      decision,
      context.versions,
    );
  });
  return {
    decisionId,
    verdict: decision.outcome,
    matchedKey: decision.matchedKey,
    basis: decision.evidence,
    hits: decision.hits.slice(0, 5).map((hit) => ({
      key: hit.key,
      name: hit.name,
      score: hit.score,
      ...(duplicate
        ? { source: hit.taskId ? "library" : "batch" }
        : { negativeReason: hit.negativeReason }),
    })),
  };
}
const allowedTools = Object.keys(toolInputs);
async function removeSession(
  transport: NonNullable<typeof client>,
  sessionID: string,
) {
  await transport.session
    .remove({ sessionID }, { signal: AbortSignal.timeout(5000) })
    .catch(() => console.warn("[opencode] cleanup failed", sessionID));
}
export async function closeOpenCodeSessions() {
  const transport = client;
  if (!transport) return;
  const sessions = [...idleSessions.values()];
  idleSessions.clear();
  await Promise.all(
    sessions.map((session) => {
      clearTimeout(session.timer);
      return removeSession(transport, session.id);
    }),
  );
}
type SessionHooks = {
  started: (id: string, promptHash: string) => Promise<void>;
  keep: boolean;
  lastSessionId: string | null;
};

export async function askOpenCode(
  kind: "generate" | "rules",
  prompt: string,
  context: {
    batchId: string;
    epoch: number;
    versions: PipelineVersions;
    signal: AbortSignal;
  },
  parse: (output: unknown) => unknown,
  hooks?: SessionHooks,
) {
  if (!client) throw new Error("OpenCode adapter unavailable");
  const transport = client;
  const signal = AbortSignal.any([
    context.signal,
    AbortSignal.timeout(120_000),
  ]);
  const modelName =
    kind === "generate"
      ? context.versions.generatorModel
      : context.versions.ruleModel;
  const [providerID, ...id] = (
    modelName ?? "opencode-go/deepseek-v4.1-flash"
  ).split("/");
  if (!providerID || !id.length) throw new Error("Invalid OpenCode model");
  const location = { directory: process.env.OPENCODE_WORKDIR! };
  const permissions: {
    action: string;
    resource: string;
    effect: "deny" | "allow";
  }[] = [
    { action: "*", resource: "*", effect: "deny" },
    ...(kind === "generate"
      ? allowedTools.map((action) => ({
          action,
          resource: "*",
          effect: "allow" as const,
        }))
      : []),
  ];
  const idle =
    kind === "generate" ? idleSessions.get(context.batchId) : undefined;
  if (idle) {
    clearTimeout(idle.timer);
    idleSessions.delete(context.batchId);
  }
  let sessionID: string | undefined;
  let keep = false;
  try {
    let latest = new Set<string>();
    if (idle?.epoch === context.epoch) {
      try {
        latest = new Set(
          (
            await transport.session.context({ sessionID: idle.id }, { signal })
          ).map((item) => item.id),
        );
        sessionID = idle.id;
      } catch {
        await removeSession(transport, idle.id);
      }
    } else if (idle || hooks?.lastSessionId) {
      await removeSession(transport, idle?.id ?? hooks!.lastSessionId!);
    }
    if (!sessionID) {
      const session = await transport.session.create(
        {
          location,
          title: "Collection Center " + kind,
          agent:
            kind === "generate" ? "collection-generate" : "collection-rules",
          model: { providerID, id: id.join("/") },
          permissions,
        },
        { signal },
      );
      sessionID = session.id;
    }
    if (kind === "generate")
      active.set(sessionID, { ...context, signal, calls: new Map() });
    if (hooks) await hooks.started(sessionID, digest(prompt));
    let partial: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      await transport.session.prompt(
        {
          sessionID,
          text: attempt
            ? prompt + "\n上次回复结构不合格，请重新只返回完整 JSON。"
            : prompt,
        },
        { signal },
      );
      await transport.session.wait({ sessionID }, { signal });
      const messages = await transport.session.context(
        { sessionID },
        { signal },
      );
      const answer = messages.findLast(
        (item) => item.type === "assistant" && !latest.has(item.id),
      );
      latest = new Set(messages.map((item) => item.id));
      if (!answer || answer.type !== "assistant" || answer.error)
        throw new Error("OpenCode assistant did not complete");
      if (
        answer.model.providerID !== providerID ||
        answer.model.id !== id.join("/")
      )
        throw new Error("OpenCode model mismatch");
      try {
        const raw = JSON.parse(
          answer.content
            .filter((part) => part.type === "text")
            .map((part) => part.text)
            .join(""),
        );
        partial = raw;
        const output = parse(raw);
        keep = hooks?.keep ?? false;
        return output;
      } catch (error) {
        if (attempt === 1 && kind === "rules") throw error;
      }
    }
    if (partial !== undefined) {
      keep = hooks?.keep ?? false;
      return partial;
    }
    throw new Error("OpenCode returned invalid JSON");
  } catch (error) {
    if (sessionID)
      await transport.session
        .interrupt({ sessionID }, { signal: AbortSignal.timeout(5000) })
        .catch(() => undefined);
    throw error;
  } finally {
    if (sessionID) {
      active.delete(sessionID);
      if (keep) {
        const id = sessionID;
        const timer = setTimeout(() => {
          idleSessions.delete(context.batchId);
          void removeSession(transport, id);
        }, 20 * 60_000);
        timer.unref();
        idleSessions.set(context.batchId, { id, epoch: context.epoch, timer });
      } else await removeSession(transport, sessionID);
    }
  }
}
