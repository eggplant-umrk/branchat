-- AI の金額の記録と、今日の全員の合計（20261128000018_ai_cost.sql）の確認（pgTAP）。
-- npm run db:test／npm run db:test:pglite で流す。
-- 3人：owner（プロジェクトを作る）、member（招待される）、stranger（無関係）

begin;
create extension if not exists pgtap with schema extensions;
-- DB にもとからある AI の記録（手元で実際に呼んだ分など）に左右されないよう、このテストの中だけ空にする（最後の rollback で元に戻る）
delete from public.ai_usage;

select plan(27);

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

-- ---------------------------------------------------------------
-- 関数の作り
-- ---------------------------------------------------------------
reset role;
-- 1
select ok((select p.prosecdef and p.proconfig @> array['search_path=""']
  from pg_proc p where p.oid = 'public.record_ai_cost(uuid, text, int, int, numeric)'::regprocedure),
  'record_ai_cost は security definer で search_path を固定している');
-- 2
select ok((select p.prosecdef and p.proconfig @> array['search_path=""']
  from pg_proc p where p.oid = 'public.ai_cost_today()'::regprocedure),
  'ai_cost_today は security definer で search_path を固定している');
-- 3
select ok(not has_function_privilege('anon', 'public.record_ai_cost(uuid, text, int, int, numeric)', 'execute'),
  'anon は record_ai_cost を呼べない');
-- 4
select ok(not has_function_privilege('anon', 'public.ai_cost_today()', 'execute'),
  'anon は ai_cost_today を呼べない');
-- 5
select ok(has_function_privilege('authenticated', 'public.ai_cost_today()', 'execute'),
  'authenticated は ai_cost_today を呼べる');
-- 6
select ok(not has_column_privilege('authenticated', 'public.ai_usage', 'cost_usd', 'insert')
  and not has_column_privilege('authenticated', 'public.ai_usage', 'cost_usd', 'update'),
  'cost_usd は表へ直接は書けない');

-- 昨日（日本時間）の金額は今日の合計に入らない
insert into public.ai_usage (user_id, project_id, kind, created_at, model, input_tokens, output_tokens, cost_usd)
values ('22222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft',
  (date_trunc('day', (now() at time zone 'UTC') + interval '9 hours') - interval '9 hours') at time zone 'UTC'
    - interval '1 second', 'claude-haiku-5-5', 100, 100, 3);

-- ---------------------------------------------------------------
-- reserve_ai_usage は行の id を返す（引数の形は変わらない）
-- ---------------------------------------------------------------
select pg_temp.login('22222222-2222-2222-2222-222222222222');
create temp table r (n int, result jsonb);
grant all on r to authenticated;
insert into r values (1, public.reserve_ai_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft', 5, 'claude'));
-- 7
select is((select result - 'id' from r where n = 1), '{"allowed": true, "used": 1, "limit": 5}'::jsonb,
  '今までの項目はそのまま返る');
-- 8
select ok((select (result ->> 'id')::uuid is not null from r where n = 1), '入れた行の id が返る');
-- 9
select is((select count(*)::int from public.ai_usage where id = (select (result ->> 'id')::uuid from r where n = 1)), 1,
  '返った id は自分の行');
-- 10
select ok((select not (public.reserve_ai_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft', 1) ? 'id')),
  '上限で記録しなかったときは id を返さない');

-- 11
select is(public.ai_cost_today(), 0::numeric, 'まだ金額を書いていなければ今日の合計は 0（昨日の分は入らない）');

-- ---------------------------------------------------------------
-- record_ai_cost
-- ---------------------------------------------------------------
-- 12
select is(public.record_ai_cost((select (result ->> 'id')::uuid from r where n = 1), 'claude-haiku-5-5', 1000, 200, 0.0002),
  '{"recorded": true, "cost_usd": 0.000200}'::jsonb, '自分の行に金額を書ける');
-- 13
select is((select array[model, input_tokens::text, output_tokens::text, cost_usd::text] from public.ai_usage
  where id = (select (result ->> 'id')::uuid from r where n = 1)),
  array['claude-haiku-5-5', '1000', '200', '0.000200'], 'モデル・トークン数・金額が入る');
-- 14
select throws_ok($$ select public.record_ai_cost((select (result ->> 'id')::uuid from r where n = 1), 'claude-haiku-5-5', 0, 0, 0) $$,
  '23505', 'already_recorded', '1 行に 1 回だけ（あとから金額を減らせない）');
-- 15
select is(public.ai_cost_today(), 0.0002::numeric, '今日の合計に入る');

insert into r values (2, public.reserve_ai_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'meeting_candidates', 5));
-- 16
select throws_ok($$ select public.record_ai_cost((select (result ->> 'id')::uuid from r where n = 2), 'claude-haiku-5-5', -1, 0, 0) $$,
  '22023', 'invalid_value', 'トークン数は負にできない');
-- 17
select throws_ok($$ select public.record_ai_cost((select (result ->> 'id')::uuid from r where n = 2), 'claude-haiku-5-5', 0, 0, 5.000001) $$,
  '22023', 'invalid_value', '1 回の金額は 5 ドルまで');
-- 18
select throws_ok($$ select public.record_ai_cost((select (result ->> 'id')::uuid from r where n = 2), ' ', 0, 0, 0) $$,
  '22023', 'invalid_value', 'モデル名は空にできない');
-- 19
select throws_ok($$ select public.record_ai_cost((select (result ->> 'id')::uuid from r where n = 2), 'claude-haiku-5-5', 0, 0, null) $$,
  '22023', 'invalid_value', '金額は null にできない');
-- 20
select throws_ok($$ select public.record_ai_cost('99999999-9999-9999-9999-999999999999', 'claude-haiku-5-5', 0, 0, 0) $$,
  'P0002', 'not_found', '無い行には書けない');

-- ほかの人は、自分の行でないので書けない。合計は見える
select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 21
select throws_ok($$ select public.record_ai_cost((select (result ->> 'id')::uuid from r where n = 2), 'claude-haiku-5-5', 0, 0, 1) $$,
  'P0002', 'not_found', '他人の行には書けない');
insert into r values (3, public.reserve_ai_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft', 5, 'gemini'));
select public.record_ai_cost((select (result ->> 'id')::uuid from r where n = 3), 'gemini-3.5-flash-lite', 10, 10, 1.5);
-- 22
-- migration 0020 から、全体の合計は 1 人の 1 日分を 1 ドルまでで数える（1.5 ドルの人は 1.0 として足す）
select is(public.ai_cost_today(), 1.0002::numeric, '今日の合計は全員の分（1 人分は 1 ドルまでで数える）');

-- メンバーでない人も合計の数字だけは読める（だれの分かは返さない）
select pg_temp.login('33333333-3333-3333-3333-333333333333');
-- 23
select is(public.ai_cost_today(), 1.0002::numeric, 'メンバーでなくても合計の数字は読める');
-- 24
select is((select count(*)::int from public.ai_usage), 0, 'ほかの人の行そのものは見えない（RLS）');

-- 金額を書いていない行（AI の usage が分からなかった呼び出し）は 0 として数える
select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 25
select is((select cost_usd from public.ai_usage where id = (select (result ->> 'id')::uuid from r where n = 2)), null::numeric,
  '金額を書かなかった行は null のまま');

reset role;
select set_config('request.jwt.claims', '', true);
-- 26
select throws_ok($$ select public.ai_cost_today() $$, '28000', 'not_authenticated', 'ログインしていなければ合計を読めない');
-- 27
select throws_ok($$ select public.record_ai_cost('99999999-9999-9999-9999-999999999999', 'm', 0, 0, 0) $$,
  '28000', 'not_authenticated', 'ログインしていなければ書けない');

select * from finish();
rollback;
