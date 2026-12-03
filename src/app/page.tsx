import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";

type Stats = { tasks: number; activeTasks: number; batches: number; runningBatches: number };
type BatchRow = {
  id: string;
  name: string;
  category: string | null;
  status: string;
  planned_count: number;
  succeeded_count: number;
  created_at: string;
};

async function loadData(): Promise<{ stats: Stats; batches: BatchRow[] } | null> {
  try {
    const statsQuery = pool.query<Stats>(`
      select
        (select count(*)::int from tasks) as "tasks",
        (select count(*)::int from tasks where status = 'active') as "activeTasks",
        (select count(*)::int from batches) as "batches",
        (select count(*)::int from batches where status in ('queued','running')) as "runningBatches"
    `);
    const batchesQuery = pool.query<BatchRow>(`
      select id, name, category, status, planned_count, succeeded_count, created_at
        from batches order by created_at desc limit 8
    `);
    const [stats, batches] = await Promise.all([statsQuery, batchesQuery]);
    return { stats: stats.rows[0], batches: batches.rows };
  } catch (err) {
    console.error("[dashboard] database unavailable", err);
    return null;
  }
}

export default async function Home() {
  const data = await loadData();

  if (!data) {
    return (
      <main>
        <header>
          <h1>Collection Center</h1>
          <p>具身智能机器人任务生成与采集管理中心</p>
        </header>
        <section>
          <h2>数据库未连接</h2>
          <p className="empty">
            先运行 <code>docker compose up -d</code> 和 <code>pnpm db:migrate</code>，然后刷新此页。
          </p>
        </section>
      </main>
    );
  }

  const { stats, batches } = data;

  return (
    <main>
      <header>
        <h1>Collection Center</h1>
        <p>具身智能机器人任务生成与采集管理中心</p>
      </header>

      <div className="grid">
        <div className="card">
          <div className="label">任务总数</div>
          <div className="value">{stats.tasks}</div>
          <div className="hint">其中运营中 {stats.activeTasks}</div>
        </div>
        <div className="card">
          <div className="label">生成批次</div>
          <div className="value">{stats.batches}</div>
          <div className="hint">排队或执行中 {stats.runningBatches}</div>
        </div>
      </div>

      <section>
        <h2>最近的批次</h2>
        {batches.length === 0 ? (
          <p className="empty">还没有批次。生成接口接上 Agent 后，这里会显示执行进度。</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>批次</th>
                <th>分类</th>
                <th>状态</th>
                <th>进度</th>
                <th>创建时间</th>
              </tr>
            </thead>
            <tbody>
              {batches.map((b) => (
                <tr key={b.id}>
                  <td>{b.name}</td>
                  <td>{b.category ?? "—"}</td>
                  <td>
                    <span className={b.status === "failed" ? "badge warn" : "badge"}>{b.status}</span>
                  </td>
                  <td>
                    {b.succeeded_count}/{b.planned_count}
                  </td>
                  <td>{new Date(b.created_at).toLocaleString("zh-CN")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
