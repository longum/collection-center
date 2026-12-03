import type { z } from "zod";
import {
  normalizeName,
  type Material,
  type MaterialHit,
  type MaterialUsage,
  type createMaterialSchema,
  type patchMaterialSchema,
  type mergeMaterialSchema,
  type listMaterialsSchema,
} from "../contracts";
import {
  advisory,
  camel,
  checkRevision,
  event,
  fail,
  first,
  paginate,
  Sql,
  type Actor,
  type Db,
} from "./db";

export const lockMaterials = (db: Db) => advisory(db, "material-namespace");
const selectMaterial = `select m.*,p.name_key,coalesce(p.name,(select detail->'before'->>'name' from audit_events
 where entity_type='material' and entity_id=m.id::text and action='merge' order by id desc limit 1)) name,
 array(select a.name from material_names a where a.material_id=m.id and not a.is_primary order by a.name_key) aliases
 from materials m left join material_names p on p.material_id=m.id and p.is_primary`;
export async function material(db: Db, id: string) {
  return camel<Material>(
    await first(
      db,
      `select id,name,aliases,available_quantity,purchase_status,revision,merged_into_id,created_at,updated_at
 from (${selectMaterial}) m where id=$1`,
      [id],
    ),
  );
}
export async function activeMaterial(db: Db, id: string) {
  const value = await material(db, id);
  if (value.mergedIntoId)
    fail("MATERIAL_MERGED", { canonicalId: value.mergedIntoId });
  return value;
}
export async function listMaterials(
  db: Db,
  q: z.infer<typeof listMaterialsSchema>,
) {
  const sql = new Sql();
  sql.where("merged_into_id is null");
  if (q.q)
    sql.where(
      "exists(select 1 from material_names n where n.material_id=page.id and strpos(n.name_key," +
        sql.add(normalizeName(q.q)) +
        ")>0)",
    );
  sql.equal("purchase_status", q.purchaseStatus);
  if (q.usedByApprovedOnly) sql.where("approved_task_count>0");
  return paginate(
    db,
    `select m.*,(select count(distinct t.id)::int from task_materials r join tasks t on t.id=r.task_id
 where r.material_id=m.id and t.status='approved') approved_task_count from (${selectMaterial}) m`,
    sql,
    q,
    "materials",
    { key: "name_key", type: "text", ascending: true },
    ({ name_key: _, ...row }) => camel<MaterialUsage>(row),
  );
}
async function setNames(db: Db, id: string, name: string, aliases: string[]) {
  const names = [name, ...aliases];
  const keys = names.map(normalizeName);
  if (new Set(keys).size !== keys.length) fail("NAME_CONFLICT");
  const {
    rows: [conflict],
  } = await db.query(
    "select material_id from material_names where name_key=any($1::text[]) and material_id<>$2 limit 1",
    [keys, id],
  );
  if (conflict) fail("NAME_CONFLICT", { materialId: conflict.material_id });
  await db.query("delete from material_names where material_id=$1", [id]);
  await db.query(
    `insert into material_names(material_id,name_key,name,is_primary)
 select $1,k,n,i=1 from unnest($2::text[],$3::text[]) with ordinality as names(k,n,i)`,
    [id, keys, names],
  );
}
export async function createMaterial(
  db: Db,
  input: z.infer<typeof createMaterialSchema>,
  actor: Actor | null,
  fixtureId?: string,
) {
  await lockMaterials(db);
  const { id } = await first<{ id: string }>(
    db,
    "insert into materials(id,purchase_status,available_quantity) values(coalesce($1::uuid,gen_random_uuid()),$2,$3) returning id",
    [
      fixtureId ?? null,
      input.purchaseStatus ?? "unpurchased",
      input.availableQuantity ?? 0,
    ],
  );
  await setNames(db, id, input.name, input.aliases ?? []);
  const result = await material(db, id);
  await event(db, actor, "material", id, "create", { after: result });
  return result;
}
export async function patchMaterial(
  db: Db,
  id: string,
  input: z.infer<typeof patchMaterialSchema>,
  actor: Actor,
) {
  await lockMaterials(db);
  const before = await activeMaterial(db, id);
  checkRevision(input.revision, before.revision);
  if (input.name !== undefined || input.aliases !== undefined)
    await setNames(
      db,
      id,
      input.name ?? before.name,
      input.aliases ?? before.aliases,
    );
  await db.query(
    "update materials set purchase_status=$2,available_quantity=$3,revision=revision+1,updated_at=now() where id=$1",
    [
      id,
      input.purchaseStatus ?? before.purchaseStatus,
      input.availableQuantity ?? before.availableQuantity,
    ],
  );
  const result = await material(db, id);
  await event(db, actor, "material", id, "edit", { before, after: result });
  return result;
}
export async function mergeMaterial(
  db: Db,
  sourceId: string,
  input: z.infer<typeof mergeMaterialSchema>,
  actor: Actor,
) {
  const { targetId } = input;
  if (targetId === sourceId)
    fail("VALIDATION_ERROR", {
      fields: [{ path: "targetId", message: "请选择不同的物料" }],
    });
  await lockMaterials(db);
  const source = await activeMaterial(db, sourceId);
  const target = await activeMaterial(db, targetId);
  checkRevision(input.sourceRevision, source.revision);
  checkRevision(input.targetRevision, target.revision);
  await db.query(
    "select id from materials where id=any($1::uuid[]) order by id for update",
    [[sourceId, targetId]],
  );
  const { rows: categories } = await db.query(
    "select category_id from category_materials where material_id=$1 order by category_id",
    [sourceId],
  );
  if (categories.length)
    await db.query(
      "select id from categories where id=any($1::uuid[]) order by id for update",
      [categories.map((row) => row.category_id)],
    );
  const { rows: affected } = await db.query(
    "update task_materials set material_id=$2 where material_id=$1 returning task_id",
    [sourceId, targetId],
  );
  const tasks = [...new Set(affected.map((row) => row.task_id))];
  await db.query(
    "update tasks set revision=revision+1,updated_at=now() where id=any($1::uuid[])",
    [tasks],
  );
  await db.query(
    "insert into category_materials(category_id,material_id) select category_id,$2 from category_materials where material_id=$1 on conflict do nothing",
    [sourceId, targetId],
  );
  await db.query("delete from category_materials where material_id=$1", [
    sourceId,
  ]);
  await db.query(
    "update categories set revision=revision+1,updated_at=now() where id=any($1::uuid[])",
    [categories.map((row) => row.category_id)],
  );
  await db.query(
    "update material_names set material_id=$2,is_primary=false where material_id=$1",
    [sourceId, targetId],
  );
  await db.query(
    "update materials set merged_into_id=$2,revision=revision+1,updated_at=now() where id=$1 or merged_into_id=$1",
    [sourceId, targetId],
  );
  await db.query(
    "update materials set revision=revision+1,updated_at=now() where id=$1",
    [targetId],
  );
  const result = {
    sourceId,
    target: await material(db, targetId),
    affectedTaskCount: tasks.length,
    affectedCategoryCount: categories.length,
  };
  await event(db, actor, "material", sourceId, "merge", {
    before: source,
    targetBefore: target,
    after: result,
  });
  return result;
}
export async function searchMaterial(db: Db, name: string) {
  const key = normalizeName(name);
  const columns =
    "m.id material_id,p.name,m.purchase_status,m.available_quantity,n.name matched_name";
  const join =
    "from material_names n join materials m on m.id=n.material_id and m.merged_into_id is null join material_names p on p.material_id=m.id and p.is_primary";
  const exact = await db.query(
    `select ${columns},1::float8 score ${join} where n.name_key=$1`,
    [key],
  );
  if (exact.rowCount)
    return {
      resolution: "matched" as const,
      candidates: exact.rows.map(camel<MaterialHit>),
    };
  const hits = await db.query(
    `select * from (select distinct on(m.id) ${columns},similarity(n.name_key,$1)::float8 score
 ${join} order by m.id,score desc,n.is_primary desc,n.name_key) hit order by score desc,material_id limit 5`,
    [key],
  );
  const candidates = hits.rows.map(camel<MaterialHit>);
  const score = candidates[0]?.score ?? 0;
  const margin = score - (candidates[1]?.score ?? 0);
  const resolution =
    Array.from(key).length <= 2
      ? "pending"
      : score >= 0.85 && margin >= 0.1
        ? "matched"
        : score < 0.4
          ? "new"
          : "pending";
  return { resolution, candidates } as const;
}
