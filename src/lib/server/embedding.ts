import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Tokenizer } from "@huggingface/tokenizers";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { TaskInput } from "../contracts";
import { ApiError, digest, type Db } from "./db";

export const fixtureMode = () =>
  (process.env.MODEL_MODE ?? "fixture") === "fixture";
const fixtureEmbedding = () =>
  (process.env.EMBEDDING_MODE ?? (fixtureMode() ? "fixture" : "openai")) ===
  "fixture";
export const embeddingVersion = () =>
  fixtureEmbedding()
    ? "fixture-embedding@1/canonical-v1"
    : (process.env.EMBEDDING_VERSION ?? "bge-m3@local/canonical-v1");
const canonical = (value: string) =>
  value.normalize("NFC").trim().replace(/\s+/gu, " ");
export function embeddingText(task: {
  name: string;
  steps: Pick<TaskInput["steps"][number], "text">[];
}) {
  return [
    canonical(task.name),
    ...task.steps.map((step) => canonical(step.text)),
  ].join("\n");
}
export const contentHash = (task: {
  name: string;
  steps: Pick<TaskInput["steps"][number], "text">[];
}) => digest(embeddingText(task));
export function vectorValue(vector: number[]) {
  if (
    vector.length !== 1024 ||
    vector.some((value) => !Number.isFinite(Math.fround(value))) ||
    !vector.some((value) => Math.fround(value) !== 0)
  )
    throw new ApiError("EMBEDDING_UNAVAILABLE");
  return JSON.stringify(vector);
}
export function fixtureVector(text: string) {
  const vector = Array<number>(1024).fill(0);
  const chars = Array.from(text);
  for (let i = 0; i < chars.length; i++) {
    const bytes = createHash("sha256")
      .update(chars.slice(i, i + 2).join(""))
      .digest();
    vector[bytes.readUInt16BE(0) % 1024] += bytes[2] % 2 ? 1 : -1;
  }
  if (!vector.some(Boolean)) vector[0] = 1;
  return vector;
}
export async function compatible(
  url: string | undefined,
  key: string | undefined,
  path: string,
  body: object,
  signal?: AbortSignal,
) {
  if (!url) throw new Error("Model endpoint unavailable");
  const timeout = AbortSignal.timeout(30_000);
  const response = await fetch(url.replace(/\/$/, "") + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(key ? { Authorization: "Bearer " + key } : {}),
    },
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
  });
  if (!response.ok)
    throw new Error("Model endpoint returned HTTP " + response.status);
  return (await response.json()) as unknown;
}
let tokenizerPromise: Promise<Tokenizer> | undefined;
async function tokenizer() {
  return (tokenizerPromise ??= (async () => {
    const folder = process.env.EMBEDDING_TOKENIZER_DIR;
    if (!folder) throw new Error("EMBEDDING_TOKENIZER_DIR is required");
    const [{ Tokenizer }, config, metadata] = await Promise.all([
      import("@huggingface/tokenizers"),
      readFile(join(folder, "tokenizer.json"), "utf8"),
      readFile(join(folder, "tokenizer_config.json"), "utf8"),
    ]);
    return new Tokenizer(JSON.parse(config), JSON.parse(metadata));
  })().catch((error) => {
    tokenizerPromise = undefined;
    throw error;
  }));
}
type Slice = { text: string; tokens: number };
function slices(value: string, tokenizer: Tokenizer) {
  const [name, ...steps] = value.split("\n");
  const parts: Slice[] = [];
  const measure = (text: string) => ({
    text,
    tokens: tokenizer.encode(text, { add_special_tokens: true }).ids.length,
  });
  let current = measure(name);
  for (const step of steps) {
    const next = measure(current.text + "\n" + step);
    if (next.tokens <= 8000) {
      current = next;
      continue;
    }
    if (current.text !== name) parts.push(current);
    current = measure(name + "\n" + step);
    if (current.tokens > 8000)
      throw new Error("A step exceeds the embedding token budget");
  }
  parts.push(current);
  return parts;
}
const embeddingResponse = z.object({
  model: z.string(),
  data: z.array(
    z.object({ index: z.number().int(), embedding: z.array(z.number()) }),
  ),
});
export async function embedMany(
  texts: string[],
  signal?: AbortSignal,
): Promise<number[][]> {
  if (fixtureEmbedding()) return texts.map(fixtureVector);
  try {
    const model = process.env.EMBEDDING_MODEL ?? "bge-m3";
    const codec = await tokenizer();
    const parts = texts.map((value) => slices(value, codec));
    const all = parts.flat();
    const vectors: number[][] = [];
    for (let start = 0; start < all.length; start += 32) {
      const input = all.slice(start, start + 32).map((part) => part.text);
      const result = embeddingResponse.parse(
        await compatible(
          process.env.EMBEDDING_BASE_URL,
          process.env.EMBEDDING_API_KEY,
          "/embeddings",
          { model, input },
          signal,
        ),
      );
      if (result.model !== model || result.data.length !== input.length)
        throw new Error("Embedding model mismatch");
      result.data
        .sort((a, b) => a.index - b.index)
        .forEach((item, index) => {
          if (item.index !== index) throw new Error("Embedding index mismatch");
          vectorValue(item.embedding);
          vectors.push(item.embedding);
        });
    }
    let offset = 0;
    return parts.map((group) => {
      const pooled = Array<number>(1024).fill(0);
      for (const part of group) {
        const weight = part.tokens;
        const vector = vectors[offset++];
        vector.forEach((value, index) => {
          pooled[index] += value * weight;
        });
      }
      const norm = Math.hypot(...pooled);
      const vector = pooled.map((value) => value / norm);
      vectorValue(vector);
      return vector;
    });
  } catch {
    throw new ApiError("EMBEDDING_UNAVAILABLE");
  }
}
export async function embedTask(
  task: { name: string; steps: Pick<TaskInput["steps"][number], "text">[] },
  signal?: AbortSignal,
) {
  return (await embedMany([embeddingText(task)], signal))[0];
}
export async function saveEmbedding(
  db: Db,
  id: string,
  hash: string,
  vector: number[],
  version = embeddingVersion(),
) {
  await db.query(
    `insert into task_embeddings(task_id,model_version,content_hash,embedding) values($1,$2,$3,$4)
 on conflict(task_id,model_version) do update set content_hash=excluded.content_hash,embedding=excluded.embedding,updated_at=now()`,
    [id, version, hash, vectorValue(vector)],
  );
}
export async function requireIndex(db: Db) {
  const { rowCount } = await db.query(
    `select 1 from tasks t where status in ('approved','pending_review','human_rejected')
 and not exists(select 1 from task_embeddings e where e.task_id=t.id and e.model_version=$1 and e.content_hash=t.current_content_hash) limit 1`,
    [embeddingVersion()],
  );
  if (rowCount) throw new ApiError("INDEX_NOT_READY");
}
