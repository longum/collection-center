-- collection-center initial schema
create extension if not exists vector;
create extension if not exists pg_trgm;

-- Scenes / categories referenced by the task spec
create table if not exists scenes (
  id           bigserial primary key,
  name         text not null unique,
  category     text,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now()
);

-- Versioned generation rules extracted from 新建任务要求.docx
create table if not exists rule_versions (
  id           bigserial primary key,
  version      text not null unique,
  title        text not null,
  content      text not null,              -- markdown, ready to inject into the prompt
  is_active    boolean not null default false,
  created_by   text,
  created_at   timestamptz not null default now()
);
create unique index if not exists rule_versions_one_active
  on rule_versions (is_active) where is_active;

-- A generation run
create table if not exists batches (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  category        text,
  status          text not null default 'queued'
                  check (status in ('queued','running','succeeded','partially_failed','failed','cancelled')),
  rule_version_id bigint references rule_versions(id),
  params          jsonb not null default '{}'::jsonb,
  planned_count   integer not null default 0,
  succeeded_count integer not null default 0,
  failed_count    integer not null default 0,
  error           text,
  created_by      text,
  created_at      timestamptz not null default now(),
  started_at      timestamptz,
  finished_at     timestamptz
);
create index if not exists batches_status_created_idx on batches (status, created_at desc);

-- Tasks produced by a batch or imported from the existing library
create table if not exists tasks (
  id            uuid primary key default gen_random_uuid(),
  batch_id      uuid references batches(id) on delete set null,
  scene_id      bigint references scenes(id),
  scene_label   text,
  name          text not null,
  difficulty    text check (difficulty in ('简单','中等','困难')),
  status        text not null default 'draft'
                check (status in ('draft','reviewing','approved','active','archived','rejected')),
  source        text not null default 'generated'
                check (source in ('generated','manual','imported')),
  duplicate_of  uuid references tasks(id),
  similar_score real,
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists tasks_status_created_idx on tasks (status, created_at desc);
create index if not exists tasks_batch_idx on tasks (batch_id);
create index if not exists tasks_name_trgm_idx on tasks using gin (name gin_trgm_ops);

create table if not exists task_steps (
  id         bigserial primary key,
  task_id    uuid not null references tasks(id) on delete cascade,
  seq        integer not null,
  action     text not null,
  bimanual   boolean not null default false,
  unique (task_id, seq)
);

create table if not exists materials (
  id         bigserial primary key,
  name       text not null unique,
  spec       text,
  created_at timestamptz not null default now()
);

create table if not exists task_materials (
  task_id     uuid not null references tasks(id) on delete cascade,
  material_id bigint not null references materials(id) on delete restrict,
  quantity    text,
  primary key (task_id, material_id)
);

-- One combined (name + steps) embedding per task, for dedupe retrieval
create table if not exists task_embeddings (
  task_id     uuid primary key references tasks(id) on delete cascade,
  model       text not null,
  embedding   vector(1024) not null,
  content_hash text not null,
  updated_at  timestamptz not null default now()
);

-- Per batch item, so failures are addressable individually
create table if not exists batch_items (
  id          bigserial primary key,
  batch_id    uuid not null references batches(id) on delete cascade,
  seq         integer not null,
  task_id     uuid references tasks(id) on delete set null,
  status      text not null default 'pending'
              check (status in ('pending','running','succeeded','failed')),
  error       text,
  raw_output  jsonb,
  attempts    integer not null default 0,
  created_at  timestamptz not null default now(),
  finished_at timestamptz,
  unique (batch_id, seq)
);

-- Audit trail for reviews and exports
create table if not exists audit_events (
  id          bigserial primary key,
  entity_type text not null,
  entity_id   text not null,
  action      text not null,
  actor       text,
  detail      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists audit_events_entity_idx on audit_events (entity_type, entity_id, created_at desc);

create or replace function touch_updated_at() returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists tasks_touch_updated_at on tasks;
create trigger tasks_touch_updated_at
  before update on tasks
  for each row execute function touch_updated_at();
