import type { QueryResultRow } from "pg";
import type { z } from "zod";
import type {
  TaskLibrary,
  exportEvaluationSchema,
  exportTasksSchema,
} from "../contracts";
import { pool } from "../db";
import { camel, event, fail, json, Sql, type Actor, type Db } from "./db";
import { exportTask, taskDetail, taskFilters, taskSelect } from "./tasks";

const maxRows = 30_000;
const deadline = 60_000;
async function streamRows(
  query: string,
  values: unknown[],
  name: string,
  actor: Actor,
  signal: AbortSignal,
  format: (db: Db, row: QueryResultRow) => Promise<object> | object,
) {
  const client = await pool.connect();
  const began = Date.now();
  let count = 0;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let release: Promise<void> | undefined;
  const finish = (success: boolean) => {
    if (release) return release;
    closed = true;
    signal.removeEventListener("abort", abort);
    if (timer) clearTimeout(timer);
    release = (async () => {
      let discard = false;
      try {
        await client.query(success ? "commit" : "rollback");
      } catch {
        discard = true;
      }
      client.release(discard);
      await event(
        pool,
        actor,
        "export",
        name,
        success ? "complete" : "interrupted",
        { rows: count, latencyMs: Date.now() - began },
      ).catch(() => undefined);
    })();
    return release;
  };
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  function abort() {
    if (!closed) controller?.error(new Error("Export interrupted"));
    void finish(false);
  }
  try {
    await client.query("begin isolation level repeatable read read only");
    await client.query("set local statement_timeout='60s'");
    const result = await client.query<{ count: number }>(
      "select count(*)::int from (select 1 from (" +
        query +
        ") export_count limit " +
        (maxRows + 1) +
        ") cap",
      values,
    );
    if (result.rows[0].count > maxRows)
      fail("EXPORT_LIMIT_EXCEEDED", { maxRows });
    await client.query(
      "declare export_rows no scroll cursor for " + query,
      values,
    );
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(value) {
        controller = value;
        signal.addEventListener("abort", abort, { once: true });
        timer = setTimeout(abort, Math.max(1, deadline - (Date.now() - began)));
        if (signal.aborted) abort();
      },
      async pull(value) {
        try {
          const { rows } = await client.query(
            "fetch forward 64 from export_rows",
          );
          if (!rows.length) {
            if (!closed) {
              await finish(true);
              value.close();
            }
            return;
          }
          for (const row of rows) {
            if (closed) return;
            const line = json(await format(client, row)) + "\n";
            if (closed) return;
            value.enqueue(encoder.encode(line));
            count++;
          }
        } catch (error) {
          if (!closed) {
            value.error(error);
            await finish(false);
          }
        }
      },
      cancel() {
        return finish(false);
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Content-Disposition":
          'attachment; filename="' +
          name +
          "-" +
          new Date().toISOString().slice(0, 10) +
          '.ndjson"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    await finish(false);
    throw error;
  }
}
export function streamTasks(
  library: TaskLibrary,
  query: z.infer<typeof exportTasksSchema>,
  actor: Actor,
  signal: AbortSignal,
) {
  const sql = taskFilters(library, query);
  return streamRows(
    `select page.id,(select c.name from categories c where c.id=page.category_id) category_name from (${taskSelect}) page
 ${sql.whereSql} order by page.created_at desc,page.id desc`,
    sql.values,
    "tasks-" + library,
    actor,
    signal,
    async (db, row) =>
      exportTask(await taskDetail(db, row.id), row.category_name),
  );
}
export function streamEvaluation(
  query: z.infer<typeof exportEvaluationSchema>,
  actor: Actor,
  signal: AbortSignal,
) {
  const sql = new Sql();
  sql.equal("source", query.source);
  sql.equal("check_type", query.checkType);
  sql.dateRange("created_at", query);
  return streamRows(
    `select id,task_id,source,check_type,expected_match,labeled_by,created_at,snapshot
 from evaluation_examples ${sql.whereSql} order by created_at desc,id desc`,
    sql.values,
    "evaluation",
    actor,
    signal,
    (_db, row) => ({ schemaVersion: 1, ...camel<object>(row) }),
  );
}
