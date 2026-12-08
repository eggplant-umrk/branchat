-- Docker 無しで migrations と RLS テストを流すための、Supabase の最小の代用品（PGlite 用）。
-- 本物の Supabase とは違う所がある（auth.users は列が少ない、Realtime のサーバーは無い）。
-- ここで通っても、最後は supabase start の上で npm run db:test を流して確かめること。

-- ロール（Supabase と同じ名前）
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
-- Supabase Auth が hook を呼ぶときの役割（本物の Supabase にはある。migration 0020 で使う）
create role supabase_auth_admin nologin noinherit;

grant usage on schema public to anon, authenticated, service_role;

-- Supabase と同じく、public に作ったテーブル・関数・シーケンスは各ロールに渡る（その上で RLS で守る）
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

-- auth スキーマ
create schema auth;
grant usage on schema auth to anon, authenticated, service_role;

create table auth.users (
  instance_id uuid,
  id uuid primary key,
  aud varchar(255),
  role varchar(255),
  email varchar(255),
  raw_user_meta_data jsonb,
  created_at timestamptz default now()
);

create function auth.uid() returns uuid
language sql stable
as $$
  select nullif(
    coalesce(
      current_setting('request.jwt.claim.sub', true),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    ),
    ''
  )::uuid;
$$;
grant execute on function auth.uid() to anon, authenticated, service_role;

-- Realtime の publication（中身の配信は無い。対象に入っているかだけ確かめられる）
create publication supabase_realtime;

create schema extensions;

-- 匿名ログイン（デモの入口、migration 20261128000019_demo）のために足した分
-- 本物の auth.users には is_anonymous の列がある。auth.jwt() は JWT の中身（claims）を返す
alter table auth.users add column is_anonymous boolean not null default false;

create function auth.jwt() returns jsonb
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')
  )::jsonb;
$$;
grant execute on function auth.jwt() to anon, authenticated, service_role;
