import "dotenv/config";
import { pool } from "../src/lib/db";
import { embeddingVersion } from "../src/lib/server/embedding";
import { exactCandidateSql } from "../src/lib/server/filter";
import type { PoolClient } from "pg";

async function prepare(db: PoolClient) {
  await db.query(`create temp table tasks (id uuid primary key,name text,status task_status,negative_reason text,
  current_content_hash text,created_at timestamptz default now());
 create index on tasks(status,created_at desc,id desc);
 create temp table task_steps(task_id uuid,seq int,action text,primary key(task_id,seq));
 create temp table task_materials(task_id uuid,input_key text,input_name text,primary key(task_id,input_key));
 create temp table task_embeddings(task_id uuid,model_version text,content_hash text,embedding vector(1024),primary key(task_id,model_version));
 create index on task_embeddings(model_version,task_id);
 create temp table synthetic(id uuid, i int, sample int);
 insert into synthetic select md5('task-'||i)::uuid,i,i%48 from generate_series(1,24000) i;
 insert into tasks(id,name,status,negative_reason,current_content_hash)
  select id,'任务 '||i,case when i%13=0 then 'human_rejected'::task_status when i%7=0 then 'pending_review'::task_status else 'approved'::task_status end,
  case when i%13=0 then '原因 '||sample end,md5(i::text)||md5(i::text) from synthetic;
 insert into task_steps select id,1,'手臂执行动作 '||sample from synthetic;
 insert into task_materials select id,'material '||sample,'物料 '||sample from synthetic;
 create temp table clusters as select i,array_agg(sin(i*3179.0+g*899.0)::float4 order by g) centroid
  from generate_series(0,47) i cross join generate_series(1,1024) g group by i;`);
  await db.query(
    `insert into task_embeddings
  select s.id,$1,t.current_content_hash,array_cat(array[sin(s.i*7.0)::float4],centroid[2:1024])::vector
  from synthetic s join tasks t using(id) join clusters c on c.i=s.sample`,
    [embeddingVersion()],
  );
  await db.query(
    "analyze tasks; analyze task_steps; analyze task_materials; analyze task_embeddings",
  );
}
type Explain = { Plan: Record<string, unknown>; "Execution Time": number };
function percentile(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.95) - 1];
}
async function measure(db: PoolClient, label: string) {
  const { rows } = await db.query<{ embedding: string }>(
    "select embedding::text embedding from task_embeddings order by task_id limit 20",
  );
  const samples: Record<string, number[]> = {
    approved: [],
    human_rejected: [],
  };
  const plans: Record<string, Explain> = {};
  for (const candidate of rows) {
    for (const group of Object.keys(samples)) {
      const result = await db.query<{ "QUERY PLAN": Explain[] }>(
        "explain (analyze,buffers,format json) " + exactCandidateSql,
        [candidate.embedding, embeddingVersion(), [group], null],
      );
      const explain = result.rows[0]["QUERY PLAN"][0];
      if (!plans[group]) plans[group] = explain;
      samples[group].push(explain["Execution Time"]);
    }
  }
  return { label, samples, plans };
}
async function main() {
  const clients = [await pool.connect(), await pool.connect()];
  try {
    await Promise.all(clients.map(prepare));
    const runs = await Promise.all(
      clients.map((db, index) => measure(db, "connection-" + (index + 1))),
    );
    const results = Object.fromEntries(
      ["approved", "human_rejected"].map((group) => [
        group,
        {
          firstQueryMs: runs.map((run) => run.samples[group][0]),
          warmP95Ms: percentile(
            runs.flatMap((run) => run.samples[group].slice(1)),
          ),
        },
      ]),
    );
    console.log(
      JSON.stringify(
        {
          rowsPerConnection: 24_000,
          concurrency: 2,
          results,
          firstPlans: runs[0].plans,
        },
        null,
        2,
      ),
    );
  } finally {
    clients.forEach((client) => client.release(true));
  }
}
main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
