-- branchchat：テーブルと型
-- プロジェクト = リポジトリ、main = 決定事項・タスク・保留事項、ブランチ = 議題ごとの会話

-- ---------------------------------------------------------------
-- 列挙型
-- ---------------------------------------------------------------
create type public.member_role as enum ('owner', 'member');
create type public.main_item_kind as enum ('decision', 'task', 'pending');
create type public.main_item_status as enum ('open', 'done', 'superseded');
create type public.branch_origin as enum ('chat', 'meeting');
create type public.branch_state as enum ('discussing', 'merge_pending', 'merged', 'stale', 'closed');
create type public.merge_request_status as enum ('draft', 'open', 'merged', 'rejected');
create type public.merge_op as enum ('add', 'update', 'close');

-- ---------------------------------------------------------------
-- profiles（auth.users と 1 対 1。行はトリガーで作る）
-- ---------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------
-- projects / project_members
-- ---------------------------------------------------------------
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now()
);

create table public.project_members (
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.member_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index project_members_user_id_idx on public.project_members (user_id);

-- ---------------------------------------------------------------
-- main_items（main の項目）
-- source_branch_id / source_message_id の外部キーは branches・messages を作った後で足す
-- ---------------------------------------------------------------
create table public.main_items (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  kind public.main_item_kind not null,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  body text not null default '',
  assignee_id uuid references public.profiles (id) on delete set null,
  due_date date,
  ball_holder_id uuid references public.profiles (id) on delete set null,
  next_review_date date,
  status public.main_item_status not null default 'open',
  source_branch_id uuid,
  source_message_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- branches から (id, project_id) で参照して、別プロジェクトの項目からブランチを切れないようにする
  unique (id, project_id)
);
create index main_items_project_id_idx on public.main_items (project_id, kind, status);

-- ---------------------------------------------------------------
-- branches（議題ごとの会話）
-- ---------------------------------------------------------------
create table public.branches (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  parent_main_item_id uuid,
  origin public.branch_origin not null default 'chat',
  state public.branch_state not null default 'discussing',
  last_message_at timestamptz,
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  unique (id, project_id),
  -- 親の main 項目は同じプロジェクトのものだけ。項目が消えたら親だけ外す
  foreign key (parent_main_item_id, project_id)
    references public.main_items (id, project_id)
    on delete set null (parent_main_item_id)
);
create index branches_project_id_idx on public.branches (project_id, state);
create index branches_parent_main_item_id_idx on public.branches (parent_main_item_id);

-- ---------------------------------------------------------------
-- messages
-- ---------------------------------------------------------------
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id),
  body text not null check (char_length(btrim(body)) between 1 and 10000),
  created_at timestamptz not null default now()
);
create index messages_branch_id_created_at_idx on public.messages (branch_id, created_at);

-- main_items の出どころ（同じプロジェクトのブランチだけ）
alter table public.main_items
  add constraint main_items_source_branch_fkey
    foreign key (source_branch_id, project_id)
    references public.branches (id, project_id)
    on delete set null (source_branch_id),
  add constraint main_items_source_message_fkey
    foreign key (source_message_id)
    references public.messages (id)
    on delete set null;

-- ---------------------------------------------------------------
-- マージ依頼（今回は画面を作らない。データの形だけ）
-- ---------------------------------------------------------------
create table public.merge_requests (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete cascade,
  status public.merge_request_status not null default 'draft',
  created_by uuid not null default auth.uid() references public.profiles (id),
  merged_by uuid references public.profiles (id),
  merged_at timestamptz,
  created_at timestamptz not null default now()
);
create index merge_requests_branch_id_idx on public.merge_requests (branch_id);

create table public.merge_request_items (
  id uuid primary key default gen_random_uuid(),
  merge_request_id uuid not null references public.merge_requests (id) on delete cascade,
  op public.merge_op not null,
  target_main_item_id uuid references public.main_items (id) on delete set null,
  kind public.main_item_kind,
  title text,
  body text,
  assignee_id uuid references public.profiles (id) on delete set null,
  due_date date,
  ball_holder_id uuid references public.profiles (id) on delete set null,
  next_review_date date,
  source_message_ids uuid[] not null default '{}',
  -- add は kind と title が要る。update / close は対象の項目が要る
  check (
    (op = 'add' and kind is not null and title is not null)
    or (op in ('update', 'close') and target_main_item_id is not null)
  )
);
create index merge_request_items_merge_request_id_idx on public.merge_request_items (merge_request_id);

-- ---------------------------------------------------------------
-- main_history（main の変更履歴 = コミットログ）
-- ---------------------------------------------------------------
create table public.main_history (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  main_item_id uuid references public.main_items (id) on delete set null,
  merge_request_id uuid references public.merge_requests (id) on delete set null,
  op public.merge_op not null,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index main_history_project_id_idx on public.main_history (project_id, created_at desc);
