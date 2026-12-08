-- migration 0017（担当 L の結論と、担当 M の書き込む口を合わせたときの食い違いの直し）のテスト（pgTAP）
-- 1. 画面（authenticated）から、結論つきの close の項目をマージ依頼の下書きに足せる
-- 2. AI セッションの口（agent_add_draft_items）から、結論つきで決定を close できる。結論が無ければ弾く

begin;
create extension if not exists pgtap with schema extensions;

select plan(5);

insert into auth.users (id, email, raw_user_meta_data, aud, role)
values ('11111111-1111-1111-1111-111111111111', 'owner@test.local', '{}', 'authenticated', 'authenticated');

create or replace function pg_temp.login(p_user uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;
create or replace function pg_temp.as_anon() returns void language sql as $$
  select set_config('role', 'anon', true),
         set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
$$;
create or replace function pg_temp.h(p_token text) returns text language sql as $$
  select encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

create temp table t (k text primary key, v text);
grant all on t to authenticated, anon;
create or replace function pg_temp.v(p_k text) returns text language sql as $$
  select v from t where k = p_k;
$$;

select pg_temp.login('11111111-1111-1111-1111-111111111111');
insert into public.projects (id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '結論と書き込む口');
insert into public.main_items (id, project_id, kind, title)
values
  ('b1b1b1b1-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'decision', '料金の方針'),
  ('b1b1b1b1-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'pending', 'ロゴの方向性');
insert into public.branches (id, project_id, title, created_by)
values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '画面から', '11111111-1111-1111-1111-111111111111'),
  ('c1c1c1c1-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'AI から', '11111111-1111-1111-1111-111111111111');
insert into public.merge_requests (id, branch_id)
values ('e1e1e1e1-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001');

-- 1
select lives_ok($$
  insert into public.merge_request_items (merge_request_id, op, target_main_item_id, conclusion)
  values ('e1e1e1e1-0000-0000-0000-000000000001', 'close', 'b1b1b1b1-0000-0000-0000-000000000002', 'A 案にする')
$$, '画面から、結論つきの close の項目をマージ依頼の下書きに足せる（0016 で外れていた conclusion の列）');

-- 2
select is(
  (select conclusion from public.merge_request_items where merge_request_id = 'e1e1e1e1-0000-0000-0000-000000000001'),
  'A 案にする', '結論が入っている');

-- AI セッションのトークン
insert into t select 'token', public.issue_agent_token('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'テスト用') ->> 'token';

select pg_temp.as_anon();

-- 3
select throws_ok(
  format($$ select public.agent_add_draft_items(%L, 200, 'c1c1c1c1-0000-0000-0000-000000000002',
    '[{"op":"close","target_main_item_id":"b1b1b1b1-0000-0000-0000-000000000001"}]'::jsonb) $$,
    pg_temp.h(pg_temp.v('token'))),
  '23514', 'conclusion_required', 'AI セッションの口から、決定を結論なしで close しようとすると弾かれる');

-- 4
select lives_ok(
  format($$ select public.agent_add_draft_items(%L, 200, 'c1c1c1c1-0000-0000-0000-000000000002',
    '[{"op":"close","target_main_item_id":"b1b1b1b1-0000-0000-0000-000000000001","conclusion":"月額 1000 円にする"}]'::jsonb) $$,
    pg_temp.h(pg_temp.v('token'))),
  'AI セッションの口から、結論つきなら決定を close できる');

reset role;
-- 5
select is(
  (select i.conclusion from public.merge_request_items i
   join public.merge_requests r on r.id = i.merge_request_id
   where r.branch_id = 'c1c1c1c1-0000-0000-0000-000000000002' and i.op = 'close'),
  '月額 1000 円にする', 'AI セッションの口から渡した結論が、下書きの項目に入っている');

select * from finish();
rollback;
