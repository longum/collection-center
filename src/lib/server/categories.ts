import { randomUUID } from "node:crypto";
import type { z } from "zod";
import {
  normalizeName,
  type Category,
  type RuleEntry,
  type RuleVersion,
  type RuleVersionSummary,
  type createCategorySchema,
  type patchCategorySchema,
  type updateRulesSchema,
  type listCategoriesSchema,
  type listRulesSchema,
} from "../contracts";
import {
  camel,
  checkRevision,
  event,
  fail,
  first,
  json,
  paginate,
  recent,
  Sql,
  type Actor,
  type Db,
} from "./db";
import { activeMaterial, lockMaterials } from "./materials";

const selectCategory = `select c.id,c.name,c.enabled,c.scene_description,c.positive_guidance,c.examples,c.revision,
 c.active_rule_version_id,r.version active_rule_version,c.created_at,c.updated_at,b.id active_batch_id,
 array(select cm.material_id from category_materials cm where cm.category_id=c.id order by cm.material_id) material_ids,
 case b.status when 'reviewing' then 'reviewing' when 'updating_rules' then 'updating_rules'
 when 'rules_failed' then 'updating_rules' when 'generating' then 'generating' when 'generation_failed' then 'generating' else 'idle' end run_state
 from categories c join rule_versions r on r.id=c.active_rule_version_id
 left join batches b on b.category_id=c.id and b.status<>'completed'`;
export async function category(db: Db, id: string) {
  return camel<Category>(
    await first(db, selectCategory + " where c.id=$1", [id]),
  );
}
export async function listCategories(
  db: Db,
  q: z.infer<typeof listCategoriesSchema>,
) {
  const sql = new Sql();
  sql.contains("name", q.q);
  sql.equal("enabled", q.enabled);
  sql.equal("run_state", q.runState);
  return paginate(
    db,
    selectCategory,
    sql,
    q,
    "categories",
    recent,
    camel<Category>,
  );
}
export async function lockCategory(db: Db, id: string) {
  await first(db, "select id from categories where id=$1 for update", [id]);
  return category(db, id);
}
export function requireIdle(value: Category) {
  if (value.activeBatchId)
    fail("CATEGORY_LOCKED", { activeBatchId: value.activeBatchId });
}
async function linkMaterials(db: Db, id: string, materialIds: string[]) {
  const unique = [...new Set(materialIds)];
  for (const materialId of unique) await activeMaterial(db, materialId);
  await db.query("delete from category_materials where category_id=$1", [id]);
  await db.query(
    "insert into category_materials(category_id,material_id) select $1,unnest($2::uuid[])",
    [id, unique],
  );
}
async function checkName(db: Db, id: string, name: string) {
  const {
    rows: [conflict],
  } = await db.query("select id from categories where name_key=$1 and id<>$2", [
    normalizeName(name),
    id,
  ]);
  if (conflict) fail("NAME_CONFLICT", { categoryId: conflict.id });
}
export async function createCategory(
  db: Db,
  input: z.infer<typeof createCategorySchema>,
  actor: Actor,
  ids: { id: string; versionId: string } = {
    id: randomUUID(),
    versionId: randomUUID(),
  },
) {
  const { id, versionId } = ids;
  await lockMaterials(db);
  await checkName(db, id, input.name);
  await db.query(
    `insert into categories(id,name,name_key,scene_description,positive_guidance,examples,active_rule_version_id)
 values($1,$2,$3,$4,$5,$6,$7)`,
    [
      id,
      input.name,
      normalizeName(input.name),
      input.sceneDescription ?? "",
      input.positiveGuidance ?? "",
      json(input.examples ?? []),
      versionId,
    ],
  );
  await db.query(
    "insert into rule_versions(id,category_id,version,source,content,created_by) values($1,$2,1,'manual','[]',$3)",
    [versionId, id, actor.id],
  );
  if (input.materialIds) await linkMaterials(db, id, input.materialIds);
  const result = await category(db, id);
  await event(db, actor, "category", id, "create", { after: result });
  return result;
}
export async function patchCategory(
  db: Db,
  id: string,
  input: z.infer<typeof patchCategorySchema>,
  actor: Actor,
) {
  await lockMaterials(db);
  const before = await lockCategory(db, id);
  requireIdle(before);
  checkRevision(input.revision, before.revision);
  const name = input.name ?? before.name;
  await checkName(db, id, name);
  await db.query(
    `update categories set name=$2,name_key=$3,scene_description=$4,positive_guidance=$5,examples=$6,
 enabled=$7,revision=revision+1,updated_at=now() where id=$1`,
    [
      id,
      name,
      normalizeName(name),
      input.sceneDescription ?? before.sceneDescription,
      input.positiveGuidance ?? before.positiveGuidance,
      json(input.examples ?? before.examples),
      input.enabled ?? before.enabled,
    ],
  );
  if (input.materialIds) await linkMaterials(db, id, input.materialIds);
  const result = await category(db, id);
  await event(db, actor, "category", id, "edit", { before, after: result });
  return result;
}
const selectRule = `select r.*,r.id=c.active_rule_version_id is_active from rule_versions r join categories c on c.id=r.category_id`;
export async function rule(db: Db, categoryId: string, versionId: string) {
  return camel<RuleVersion>(
    await first(db, selectRule + " where r.category_id=$1 and r.id=$2", [
      categoryId,
      versionId,
    ]),
  );
}
export async function listRules(
  db: Db,
  id: string,
  q: z.infer<typeof listRulesSchema>,
) {
  await category(db, id);
  const sql = new Sql();
  sql.equal("category_id", id);
  return paginate(
    db,
    selectRule,
    sql,
    q,
    "rules/" + id,
    { key: "version", type: "integer", ascending: false },
    ({ content: _, ...row }) => camel<RuleVersionSummary>(row),
  );
}
export function compareRules(from: RuleEntry[], to: RuleEntry[]) {
  const before = new Map(from.map((entry) => [entry.key, entry]));
  const after = new Map(to.map((entry) => [entry.key, entry]));
  return {
    added: to.filter((entry) => !before.has(entry.key)),
    removed: from.filter((entry) => !after.has(entry.key)),
    changed: to.flatMap((entry) => {
      const previous = before.get(entry.key);
      return previous &&
        (entry.prohibition !== previous.prohibition ||
          entry.reason !== previous.reason)
        ? [{ key: entry.key, before: previous, after: entry }]
        : [];
    }),
  };
}
export type RuleOrigin =
  | { type: "manual"; actor: Actor }
  | { type: "rollback"; actor: Actor; restoredFromId: string }
  | {
      type: "agent";
      batchId: string;
      modelVersion: string;
      promptVersion: string;
      noNewInput: boolean;
    };
export async function publishRule(
  db: Db,
  current: Category,
  content: RuleEntry[],
  origin: RuleOrigin,
) {
  const actor = origin.type === "agent" ? null : origin.actor;
  const { id } = await first<{ id: string }>(
    db,
    `insert into rule_versions(category_id,version,parent_id,restored_from_id,source,content,created_by,source_batch_id,model_version,prompt_version)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
    [
      current.id,
      current.activeRuleVersion + 1,
      current.activeRuleVersionId,
      origin.type === "rollback" ? origin.restoredFromId : null,
      origin.type,
      json(content),
      actor?.id ?? null,
      origin.type === "agent" ? origin.batchId : null,
      origin.type === "agent" ? origin.modelVersion : null,
      origin.type === "agent" ? origin.promptVersion : null,
    ],
  );
  await db.query(
    "update categories set active_rule_version_id=$2,revision=revision+1,updated_at=now() where id=$1",
    [current.id, id],
  );
  await event(db, actor, "category", current.id, "publish_rule", {
    before: current.activeRuleVersionId,
    after: id,
    no_new_input: origin.type === "agent" && origin.noNewInput,
  });
  return rule(db, current.id, id);
}
export async function updateRules(
  db: Db,
  id: string,
  input:
    | z.infer<typeof updateRulesSchema>
    | { expectedActiveVersionId: string },
  actor: Actor,
  restoreId?: string,
) {
  const current = await lockCategory(db, id);
  requireIdle(current);
  if (current.activeRuleVersionId !== input.expectedActiveVersionId)
    fail("RULE_VERSION_CONFLICT", {
      activeVersionId: current.activeRuleVersionId,
    });
  if (restoreId)
    return publishRule(db, current, (await rule(db, id, restoreId)).content, {
      type: "rollback",
      actor,
      restoredFromId: restoreId,
    });
  if (!("content" in input)) fail("VALIDATION_ERROR");
  const content = input.content.map((entry) => ({
    ...entry,
    key: entry.key ?? randomUUID(),
  }));
  if (new Set(content.map((entry) => entry.key)).size !== content.length)
    fail("VALIDATION_ERROR", {
      fields: [{ path: "content", message: "规则 key 重复" }],
    });
  return publishRule(db, current, content, { type: "manual", actor });
}
