import "dotenv/config";
import { parseArgs } from "node:util";
import { z } from "zod";
import {
  checkSchema,
  decisionCandidateSchema,
  taskInputSchema,
  uuid,
  type CheckType,
} from "../src/lib/contracts";
import { pool } from "../src/lib/db";
import { pipelineVersions } from "../src/lib/server/batches";
import { digest, stable } from "../src/lib/server/db";
import { embedTask, embeddingVersion } from "../src/lib/server/embedding";
import {
  candidates,
  judge,
  selectMatch,
  type JudgeDeployment,
} from "../src/lib/server/filter";

const rowSchema = z.object({
  id: uuid,
  task_id: uuid,
  check_type: checkSchema,
  expected_match: z.boolean(),
  snapshot: z.object({
    target: taskInputSchema,
    candidates: z.array(decisionCandidateSchema),
    policyVersion: z.string().nullable(),
    originalDecision: z
      .object({ matchedCandidateKey: z.string().nullable() })
      .nullable(),
  }),
});
const profileSchema = z.object({
  model: z.string(),
  baseUrl: z.url(),
  keyEnv: z.string().optional(),
});
type Counters = {
  samples: number;
  falsePositive: number;
  falseNegative: number;
};
async function main() {
  const { values } = parseArgs({
    options: { baseline: { type: "string" }, candidate: { type: "string" } },
  });
  const { baseline, candidate } = values;
  if (!baseline || !candidate)
    throw new Error(
      "用法 pnpm eval:judge --baseline <version> --candidate <version>",
    );
  const profiles = z
    .record(z.string(), profileSchema)
    .parse(JSON.parse(process.env.JUDGE_EVAL_PROFILES ?? "{}"));
  const versions = pipelineVersions();
  function deployment(version: string): JudgeDeployment | undefined {
    if (version === "fixture-judge@1" || version === versions.judge)
      return undefined;
    const profile = profiles[version];
    if (!profile) throw new Error("未配置评估模型版本 " + version);
    return {
      ...profile,
      apiKey: profile.keyEnv ? process.env[profile.keyEnv] : undefined,
    };
  }
  const names = [baseline, candidate];
  const deployments = names.map(deployment);
  const { rows } = await pool.query(
    "select id,task_id,check_type,expected_match,snapshot from evaluation_examples order by id",
  );
  const dataset = z.array(rowSchema).parse(rows);
  const checks: CheckType[] = ["duplicate", "negative_reason"];
  const counts = checks.map((check) => ({
    check,
    positive: dataset.filter(
      (row) => row.check_type === check && row.expected_match,
    ).length,
    negative: dataset.filter(
      (row) => row.check_type === check && !row.expected_match,
    ).length,
  }));
  const datasetHash = digest(stable(dataset));
  if (counts.some((count) => count.positive < 10 || count.negative < 10)) {
    console.log(
      JSON.stringify({ datasetHash, counts, result: "INSUFFICIENT_SAMPLES" }),
    );
    process.exitCode = 1;
    return;
  }
  const blank = (): Record<CheckType, Counters> => ({
    duplicate: { samples: 0, falsePositive: 0, falseNegative: 0 },
    negative_reason: { samples: 0, falsePositive: 0, falseNegative: 0 },
  });
  const results = names.map((version) => ({
    version,
    fixed: blank(),
    retrieved: blank(),
  }));
  const recall = { expectedCandidates: 0, foundCandidates: 0 };
  const examples: object[] = [];
  for (const row of dataset) {
    const versioned = { policy: row.snapshot.policyVersion ?? versions.policy };
    const vector = await embedTask(row.snapshot.target);
    const refreshed = await candidates(
      pool,
      row.check_type,
      vector,
      embeddingVersion(),
      undefined,
      row.task_id,
    );
    const originalKey = row.snapshot.originalDecision?.matchedCandidateKey;
    if (row.expected_match && originalKey) {
      recall.expectedCandidates++;
      if (refreshed.some((hit) => hit.key === originalKey))
        recall.foundCandidates++;
    }
    for (const [index, result] of results.entries()) {
      for (const [kind, hits] of [
        ["fixed", row.snapshot.candidates],
        ["retrieved", refreshed],
      ] as const) {
        const input = hits.map((hit) => ({ ...hit, judgment: null }));
        const judged = await judge(
          row.check_type,
          row.snapshot.target,
          input,
          { ...versioned, judge: result.version },
          undefined,
          deployments[index],
        );
        const byKey = new Map(judged.map((item) => [item.key, item]));
        const match = selectMatch(
          row.check_type,
          input.map((hit) => ({
            ...hit,
            judgment: byKey.get(hit.key) ?? null,
          })),
        );
        const tally = result[kind][row.check_type];
        tally.samples++;
        if (!row.expected_match && match) tally.falsePositive++;
        if (row.expected_match && !match) tally.falseNegative++;
        examples.push({
          id: row.id,
          version: result.version,
          kind,
          matchedKey: match?.key ?? null,
          expectedMatch: row.expected_match,
        });
      }
    }
  }
  const [before, after] = results;
  const regressions = (["fixed", "retrieved"] as const).flatMap((kind) =>
    checks
      .filter((check) => {
        const old = before[kind][check];
        const next = after[kind][check];
        return (
          next.falsePositive > old.falsePositive ||
          next.falseNegative > old.falseNegative
        );
      })
      .map((check) => ({ kind, check })),
  );
  console.log(
    JSON.stringify({
      datasetHash,
      counts,
      results,
      recall,
      regressions,
      examples,
    }),
  );
  if (regressions.length) process.exitCode = 1;
}
main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
