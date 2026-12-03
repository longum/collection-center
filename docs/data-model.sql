-- PostgreSQL 16 + pgvector. Replace the draft 0001 only on a fresh database.
-- The migration runner owns BEGIN/COMMIT. See architecture.md for write protocols.
create extension if not exists vector;
create extension if not exists pg_trgm;

create type user_role as enum ('task_operations', 'material_purchasing');
create type batch_status as enum ('generating', 'reviewing', 'updating_rules', 'completed', 'generation_failed', 'rules_failed');
create type task_status as enum ('pending_review', 'approved', 'human_rejected', 'machine_discarded');
create type task_source as enum ('generated', 'imported');
create type rule_source as enum ('agent', 'manual', 'rollback');
create type purchase_status as enum ('purchased', 'unpurchased');
create type filter_check as enum ('duplicate', 'negative_reason');
create type filter_outcome as enum ('clear', 'matched', 'unavailable', 'skipped');
create type material_resolution as enum ('matched', 'auto_created', 'pending', 'confirmed_existing', 'confirmed_new');
create type audit_label as enum ('correct_discard', 'false_positive');

create table users (
  id uuid primary key default gen_random_uuid(),
  username text not null unique check (username = lower(btrim(username)) and username <> ''),
  password_hash text not null,
  role user_role not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create table user_sessions (
  token_hash bytea primary key check (octet_length(token_hash) = 32),
  user_id uuid not null references users(id),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index user_sessions_expiry_idx on user_sessions (expires_at);

create table categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  name_key text not null unique,
  scene_description text not null default '',
  positive_guidance text not null default '',
  examples jsonb not null default '[]' check (jsonb_typeof(examples) = 'array'),
  enabled boolean not null default true,
  active_rule_version_id uuid not null,
  revision integer not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table rule_versions (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references categories(id),
  version integer not null check (version > 0),
  parent_id uuid,
  restored_from_id uuid,
  source rule_source not null,
  content jsonb not null check (jsonb_typeof(content) = 'array'),
  created_by uuid references users(id),
  source_batch_id uuid,
  model_version text,
  prompt_version text,
  created_at timestamptz not null default now(),
  unique (category_id, id),
  unique (category_id, version),
  unique (source_batch_id),
  foreign key (category_id, parent_id) references rule_versions(category_id, id),
  foreign key (category_id, restored_from_id) references rule_versions(category_id, id),
  check ((version = 1) = (parent_id is null)),
  check ((source = 'rollback') = (restored_from_id is not null)),
  check (
    (source = 'agent' and source_batch_id is not null and model_version is not null
      and prompt_version is not null and created_by is null)
    or (source in ('manual', 'rollback') and source_batch_id is null
      and model_version is null and prompt_version is null and created_by is not null)
  )
);

alter table categories add constraint categories_active_rule_fk
  foreign key (id, active_rule_version_id) references rule_versions(category_id, id)
  deferrable initially deferred;

create table batches (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references categories(id),
  created_by uuid not null references users(id),
  status batch_status not null default 'generating',
  rule_version_id uuid not null,
  resulting_rule_version_id uuid,
  requested_count integer not null check (requested_count between 1 and 2000),
  config_snapshot jsonb not null check (jsonb_typeof(config_snapshot) = 'object'),
  pipeline_versions jsonb not null check (jsonb_typeof(pipeline_versions) = 'object'),
  last_error_code text,
  failed_item_seq integer,
  active_job_id uuid,
  run_epoch integer not null default 1 check (run_epoch > 0),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  review_ready_at timestamptz,
  submitted_at timestamptz,
  submitted_by uuid references users(id),
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (category_id, id),
  unique (category_id, id, rule_version_id),
  foreign key (category_id, rule_version_id) references rule_versions(category_id, id),
  foreign key (category_id, resulting_rule_version_id) references rule_versions(category_id, id),
  check ((status in ('generation_failed', 'rules_failed')) = (last_error_code is not null)),
  check ((status in ('reviewing', 'updating_rules', 'rules_failed', 'completed')) = (review_ready_at is not null)),
  check ((status in ('updating_rules', 'rules_failed', 'completed')) = (submitted_at is not null)),
  check ((submitted_at is null) = (submitted_by is null)),
  check ((status = 'completed') = (resulting_rule_version_id is not null and completed_at is not null)),
  check ((resulting_rule_version_id is null) = (completed_at is null))
);
create unique index batches_one_open_per_category on batches (category_id) where status <> 'completed';
create index batches_category_timeline_idx on batches (category_id, created_at desc, id desc);
create index batches_timeline_idx on batches (created_at desc, id desc);
alter table rule_versions add constraint rule_versions_source_batch_fk
  foreign key (category_id, source_batch_id) references batches(category_id, id);

create table rule_update_steps (
  batch_id uuid not null references batches(id),
  seq integer not null check (seq > 0),
  input_task_ids uuid[] not null,
  proposed_rules jsonb not null check (jsonb_typeof(proposed_rules) = 'array'),
  proposed_changes jsonb not null check (jsonb_typeof(proposed_changes) = 'array'),
  created_at timestamptz not null default now(),
  primary key (batch_id, seq)
);

create table batch_chunks (
  batch_id uuid not null references batches(id),
  first_seq integer not null check (first_seq > 0),
  slot_count integer not null check (slot_count between 1 and 20),
  attempts integer not null default 0 check (attempts >= 0),
  session_id text,
  accepted_at timestamptz,
  primary key (batch_id, first_seq)
);

create table batch_items (
  batch_id uuid not null,
  seq integer not null check (seq > 0),
  chunk_first_seq integer not null check (chunk_first_seq <= seq),
  candidate jsonb,
  generation_model_version text,
  invalid_code text,
  created_at timestamptz not null default now(),
  primary key (batch_id, seq),
  foreign key (batch_id, chunk_first_seq) references batch_chunks(batch_id, first_seq),
  check ((candidate is null) <> (invalid_code is null)),
  check ((candidate is null) = (generation_model_version is null)),
  check (candidate is null or jsonb_typeof(candidate) = 'object')
);
alter table batches add constraint batches_failed_item_fk
  foreign key (id, failed_item_seq) references batch_items(batch_id, seq);

create table tasks (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references categories(id),
  batch_id uuid,
  batch_seq integer,
  rule_version_id uuid,
  generation_model_version text,
  source task_source not null,
  import_key text unique,
  name text not null check (btrim(name) <> ''),
  status task_status not null,
  negative_reason text,
  missed_check filter_check,
  current_content_hash text not null check (current_content_hash ~ '^[0-9a-f]{64}$'),
  revision integer not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (batch_id, batch_seq),
  foreign key (category_id, batch_id, rule_version_id) references batches(category_id, id, rule_version_id),
  foreign key (batch_id, batch_seq) references batch_items(batch_id, seq),
  check (
    (source = 'generated' and batch_id is not null and batch_seq is not null and rule_version_id is not null
      and generation_model_version is not null and import_key is null)
    or (source = 'imported' and import_key is not null and batch_id is null and batch_seq is null
      and rule_version_id is null and generation_model_version is null and status = 'approved')
  ),
  check ((status = 'human_rejected' and nullif(btrim(negative_reason), '') is not null)
    or (status <> 'human_rejected' and negative_reason is null)),
  check (missed_check is null or status = 'human_rejected')
);
create index tasks_status_timeline_idx on tasks (status, created_at desc, id desc);
create index tasks_category_status_timeline_idx on tasks (category_id, status, created_at desc, id desc);
create index tasks_batch_status_idx on tasks (batch_id, status, batch_seq);
create index tasks_name_trgm_idx on tasks using gin (name gin_trgm_ops);
create index tasks_rejection_trgm_idx on tasks using gin (negative_reason gin_trgm_ops)
  where status = 'human_rejected';

create table task_steps (
  task_id uuid not null references tasks(id),
  seq integer not null check (seq > 0),
  action text not null check (btrim(action) <> ''),
  primary key (task_id, seq)
);

create table materials (
  id uuid primary key default gen_random_uuid(),
  purchase_status purchase_status not null default 'unpurchased',
  available_quantity integer not null default 0 check (available_quantity >= 0),
  merged_into_id uuid references materials(id),
  revision integer not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (merged_into_id is distinct from id)
);

-- The canonical name and all aliases share one globally unique key namespace.
create table material_names (
  name_key text primary key check (btrim(name_key) <> ''),
  material_id uuid not null references materials(id),
  name text not null check (btrim(name) <> ''),
  is_primary boolean not null default false
);
create unique index material_names_one_primary_idx on material_names (material_id) where is_primary;
create index material_names_material_idx on material_names (material_id, name_key);
create index material_names_trgm_idx on material_names using gin (name_key gin_trgm_ops);

create table category_materials (
  category_id uuid not null references categories(id),
  material_id uuid not null references materials(id),
  primary key (category_id, material_id)
);
create index category_materials_material_idx on category_materials (material_id, category_id);

-- One input-name reference per task. Several references may resolve to one ID.
create table task_materials (
  task_id uuid not null references tasks(id),
  id uuid not null default gen_random_uuid(),
  input_name text not null check (btrim(input_name) <> ''),
  input_key text not null,
  material_id uuid references materials(id),
  resolution material_resolution not null,
  candidate_snapshot jsonb not null default '[]' check (jsonb_typeof(candidate_snapshot) = 'array'),
  primary key (task_id, id),
  unique (task_id, input_key),
  check ((resolution = 'pending') = (material_id is null))
);
create index task_materials_usage_idx on task_materials (material_id, task_id) where material_id is not null;

create table task_step_materials (
  task_id uuid not null,
  step_seq integer not null,
  task_material_id uuid not null,
  primary key (task_id, step_seq, task_material_id),
  foreign key (task_id, step_seq) references task_steps(task_id, seq) on delete cascade,
  foreign key (task_id, task_material_id) references task_materials(task_id, id) on delete cascade
);

-- Dense cosine exact search at launch. Model versions are isolated by identity.
create table task_embeddings (
  task_id uuid not null references tasks(id),
  model_version text not null,
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  embedding vector(1024) not null,
  updated_at timestamptz not null default now(),
  primary key (task_id, model_version)
);
create index task_embeddings_model_idx on task_embeddings (model_version, task_id);

-- Each row describes one loop/final check attempt. final checks can be marked skipped.
create table filter_decisions (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references batches(id),
  batch_seq integer,
  task_id uuid references tasks(id),
  phase text not null check (phase in ('loop', 'final')),
  check_type filter_check not null,
  outcome filter_outcome not null,
  attempt_key text not null,
  target_snapshot jsonb not null check (jsonb_typeof(target_snapshot) = 'object'),
  scope jsonb not null check (jsonb_typeof(scope) = 'object'),
  candidates jsonb not null check (jsonb_typeof(candidates) = 'array'),
  matched_candidate_key text,
  evidence text not null,
  embedding_version text not null,
  judge_version text not null,
  prompt_version text not null,
  policy_version text not null,
  latency_ms integer not null check (latency_ms >= 0),
  failure_code text,
  created_at timestamptz not null default now(),
  foreign key (batch_id, batch_seq) references batch_items(batch_id, seq),
  unique (batch_id, attempt_key, check_type),
  check ((phase = 'final') = (batch_seq is not null)),
  check ((outcome = 'matched') = (matched_candidate_key is not null)),
  check ((outcome = 'unavailable') = (failure_code is not null))
);
create index filter_decisions_task_idx on filter_decisions (task_id, created_at, id);
create index filter_decisions_item_idx on filter_decisions (batch_id, batch_seq, check_type, created_at);

create table audit_samples (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null unique references tasks(id),
  decision_id uuid not null references filter_decisions(id),
  sampled_by uuid not null references users(id),
  sampled_at timestamptz not null default now(),
  label audit_label,
  label_note text,
  labeled_by uuid references users(id),
  labeled_at timestamptz,
  restored_by uuid references users(id),
  restored_at timestamptz,
  check ((label is null and labeled_by is null and labeled_at is null)
    or (label is not null and labeled_by is not null and labeled_at is not null)),
  check ((restored_at is null) = (restored_by is null)),
  check (restored_at is null or label is not distinct from 'false_positive'::audit_label)
);
create index audit_samples_queue_idx on audit_samples (sampled_at, id) where label is null;

create table evaluation_examples (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references tasks(id),
  audit_sample_id uuid unique references audit_samples(id),
  source text not null check (source in ('audit', 'missed_check')),
  check_type filter_check not null,
  expected_match boolean not null,
  labeled_by uuid not null references users(id),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  created_at timestamptz not null default now(),
  unique (task_id, source),
  check ((source = 'audit') = (audit_sample_id is not null)),
  check (source <> 'missed_check' or expected_match)
);

create table audit_events (
  id bigint generated always as identity primary key,
  entity_type text not null,
  entity_id text not null,
  action text not null,
  actor_id uuid references users(id),
  request_id text not null,
  detail jsonb not null default '{}' check (jsonb_typeof(detail) = 'object'),
  created_at timestamptz not null default now()
);
create index audit_events_entity_idx on audit_events (entity_type, entity_id, created_at desc, id desc);

create table idempotency_keys (
  actor_id uuid not null references users(id),
  operation text not null,
  key uuid not null,
  request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
  response_status integer not null check (response_status between 200 and 299),
  response_body jsonb not null,
  created_at timestamptz not null default now(),
  primary key (actor_id, operation, key)
);
create index idempotency_keys_created_idx on idempotency_keys (created_at);
