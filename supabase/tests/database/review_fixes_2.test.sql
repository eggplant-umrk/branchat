-- レビューの指摘（第3周）の確認（pgTAP）。npm run db:test／npm run db:test:pglite で流す。
-- 3人：owner（プロジェクトを作る）、member（招待される）、stranger（無関係）

begin;
create extension if not exists pgtap with schema extensions;

select plan(28);

-- ---------------------------------------------------------------
-- 準備
-- ---------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('11111111-1111-1111-1111-111111111111', 'owner@test.local', '{"display_name":"オーナー"}', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'member@test.local', '{}', 'authenticated', 'authenticated'),
  ('33333333-3333-3333-3333-333333333333', 'stranger@test.local', '{}', 'authenticated', 'authenticated');

create or replace function pg_temp.login(p_user uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;

select pg_temp.login('11111111-1111-1111-1111-111111111111');
insert into public.projects (id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'テストのプロジェクト');
select public.add_member_by_email('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'member@test.local');
insert into public.branches (id, project_id, title)
values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '料金の相談'),
  ('c2c2c2c2-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '別の相談');

-- ---------------------------------------------------------------
-- 指摘1：マージ済みのブランチは、手で状態を変えられない
-- ---------------------------------------------------------------
insert into public.merge_requests (id, branch_id)
values ('f1f1f1f1-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001');
insert into public.merge_request_items (merge_request_id, op, kind, title)
values ('f1f1f1f1-0000-0000-0000-000000000001', 'add', 'task', '料金を決める');
select public.open_merge_request('f1f1f1f1-0000-0000-0000-000000000001');
select public.merge_merge_request('f1f1f1f1-0000-0000-0000-000000000001');

-- 1
select is((select state::text from public.branches where id = 'c1c1c1c1-0000-0000-0000-000000000001'),
  'merged', '（前提）マージしたブランチは merged');

select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 2
select throws_ok($$
  update public.branches set state = 'discussing' where id = 'c1c1c1c1-0000-0000-0000-000000000001'
$$, '42501', 'state_not_allowed', 'マージ済みのブランチを議論中に戻せない');
-- 3
select throws_ok($$
  update public.branches set state = 'stale' where id = 'c1c1c1c1-0000-0000-0000-000000000001'
$$, '42501', 'state_not_allowed', 'マージ済みのブランチを停滞にできない');

select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 4
select throws_ok($$
  update public.branches set state = 'closed' where id = 'c1c1c1c1-0000-0000-0000-000000000001'
$$, '42501', 'state_not_allowed', 'owner でもマージ済みのブランチをクローズにできない');
-- 5
select lives_ok($$
  update public.branches set title = '料金の相談（済）' where id = 'c1c1c1c1-0000-0000-0000-000000000001'
$$, 'マージ済みでも、状態以外（題名）は直せる');
-- 6
select is((select state::text from public.branches where id = 'c1c1c1c1-0000-0000-0000-000000000001'),
  'merged', 'マージ済みのまま');

-- ---------------------------------------------------------------
-- 指摘3：reserve_ai_usage（数える・入れるを 1 つの RPC で）
-- ---------------------------------------------------------------
reset role;
-- 7
select ok((select p.prosecdef and p.proconfig @> array['search_path=""']
  from pg_proc p where p.oid = 'public.reserve_ai_usage(uuid, text, int, text)'::regprocedure),
  'reserve_ai_usage は security definer で search_path を固定している');
-- 8
select ok((select p.prosrc like '%pg_advisory_xact_lock(hashtext(v_uid::text))%'
  from pg_proc p where p.oid = 'public.reserve_ai_usage(uuid, text, int, text)'::regprocedure),
  'reserve_ai_usage はユーザーごとの advisory lock で順番に並べる');
-- 9
select ok(not has_function_privilege('anon', 'public.reserve_ai_usage(uuid, text, int, text)', 'execute'),
  'anon は reserve_ai_usage を呼べない');

-- 昨日（日本時間）の記録は数えない
insert into public.ai_usage (user_id, project_id, kind, created_at)
values ('22222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft',
  (date_trunc('day', (now() at time zone 'UTC') + interval '9 hours') - interval '9 hours') at time zone 'UTC'
    - interval '1 second');

select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 10
select is(public.reserve_ai_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft', 2) - 'id',
  '{"allowed": true, "used": 1, "limit": 2}'::jsonb, '1 回目は記録される（昨日の記録は数えない）');
-- 11
select is(public.reserve_ai_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'meeting_candidates', 2) - 'id',
  '{"allowed": true, "used": 2, "limit": 2}'::jsonb, '上限ちょうどの 2 回目も記録される');
-- 12
select is(public.reserve_ai_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft', 2) - 'id',
  '{"allowed": false, "used": 2, "limit": 2}'::jsonb, '上限を超える 3 回目は記録されない');
-- 13
select is((select count(*)::int from public.ai_usage), 3, '記録は昨日の 1 件と今日の 2 件だけ');
-- 14
select is((select array_agg(kind::text order by created_at, kind) from public.ai_usage where created_at >= now()),
  array['meeting_candidates', 'merge_draft'], '記録の種類はそのまま入る');
-- 15
select throws_ok($$ select public.reserve_ai_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft', 0) $$,
  '22023', 'invalid_limit', '上限が 1 未満なら呼べない');

-- 指摘2：フォールバックで Claude を呼ぶ前の予約は provider つきで入る
-- 16
select is(public.reserve_ai_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft', 3, 'claude') - 'id',
  '{"allowed": true, "used": 3, "limit": 3}'::jsonb, 'Claude の分も同じ上限の中で数える');
-- 17
select is(public.reserve_ai_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft', 3, 'claude') - 'id',
  '{"allowed": false, "used": 3, "limit": 3}'::jsonb, '上限を超えていれば Claude の分は予約できない');
-- 18
select is((select count(*)::int from public.ai_usage where provider = 'claude'), 1,
  'provider は予約した分だけ claude で残る（入らなかった分は残らない）');
-- 19
select is((select count(*)::int from public.ai_usage where provider is null), 3, 'provider を渡さない記録は null');
-- 20
select throws_ok($$ select public.reserve_ai_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft', 99, 'openai') $$,
  '23514', null, 'provider は gemini・claude のほかは入らない');

select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 21
select is(public.reserve_ai_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft', 2) - 'id',
  '{"allowed": true, "used": 1, "limit": 2}'::jsonb, 'ほかの人の回数は数えない');

select pg_temp.login('33333333-3333-3333-3333-333333333333');
-- 22
select throws_ok($$ select public.reserve_ai_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft', 2) $$,
  'P0002', 'not_found', 'メンバーでないプロジェクトの名前では記録できない');

reset role;
select set_config('request.jwt.claims', '', true);
-- 23
select throws_ok($$ select public.reserve_ai_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft', 2) $$,
  '28000', 'not_authenticated', 'ログインしていなければ記録できない');

-- ---------------------------------------------------------------
-- 指摘7：open になった時刻（opened_at）
-- ---------------------------------------------------------------
select pg_temp.login('22222222-2222-2222-2222-222222222222');
insert into public.merge_requests (id, branch_id)
values ('f2f2f2f2-0000-0000-0000-000000000002', 'c2c2c2c2-0000-0000-0000-000000000002');
insert into public.merge_request_items (merge_request_id, op, kind, title)
values ('f2f2f2f2-0000-0000-0000-000000000002', 'add', 'task', '見積もりを出す');
-- 24
select is((select opened_at from public.merge_requests where id = 'f2f2f2f2-0000-0000-0000-000000000002'),
  null::timestamptz, '下書きのあいだは opened_at は空');
-- 25
select throws_ok($$
  insert into public.merge_requests (branch_id, opened_at)
  values ('c2c2c2c2-0000-0000-0000-000000000002', now() - interval '3 days')
$$, '42501', null, 'opened_at は作るときに指定できない');
-- 26
select throws_ok($$
  update public.merge_requests set opened_at = now() - interval '3 days'
  where id = 'f2f2f2f2-0000-0000-0000-000000000002'
$$, '42501', null, 'opened_at は直接書き換えられない');
select public.open_merge_request('f2f2f2f2-0000-0000-0000-000000000002');
-- 27
select is((select opened_at from public.merge_requests where id = 'f2f2f2f2-0000-0000-0000-000000000002'),
  now(), 'open_merge_request で opened_at に今の時刻が入る');
-- 28
select is((select status::text from public.merge_requests where id = 'f2f2f2f2-0000-0000-0000-000000000002'),
  'open', 'open_merge_request は今までどおり open にする');

select * from finish();
rollback;
