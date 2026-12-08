-- Claude で答えた分だけの金額の合計（20261128000025_claude_cost_limit.sql）の確認（pgTAP）。
-- npm run db:test／npm run db:test:pglite で流す。
-- 2人：owner（プロジェクトを作る）、member（招待される）

begin;
create extension if not exists pgtap with schema extensions;
-- DB にもとからある AI の記録に左右されないよう、このテストの中だけ空にする（最後の rollback で元に戻る）
delete from public.ai_usage;

select plan(14);

insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('11111111-1111-1111-1111-111111111111', 'owner@test.local', '{"display_name":"オーナー"}', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'member@test.local', '{}', 'authenticated', 'authenticated');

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
  from pg_proc p where p.oid = 'public.claude_cost_since(timestamptz)'::regprocedure),
  'claude_cost_since は security definer で search_path を固定している');
-- 2
select ok(not has_function_privilege('anon', 'public.claude_cost_since(timestamptz)', 'execute'),
  'anon は claude_cost_since を呼べない');
-- 3
select ok(has_function_privilege('authenticated', 'public.claude_cost_since(timestamptz)', 'execute'),
  'authenticated は claude_cost_since を呼べる');

-- ---------------------------------------------------------------
-- どちらの AI で答えたかが残る（reserve_ai_usage の provider、record_ai_cost の model）
-- ---------------------------------------------------------------
select pg_temp.login('22222222-2222-2222-2222-222222222222');
create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated;
insert into ids
select 'gemini', (public.reserve_ai_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft', 30, 'gemini') ->> 'id')::uuid;
insert into ids
select 'claude', (public.reserve_ai_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft', 30, 'claude') ->> 'id')::uuid;
select public.record_ai_cost((select id from ids where name = 'gemini'), 'gemini-3.5-flash-lite', 1000, 500, 0.20);
select public.record_ai_cost((select id from ids where name = 'claude'), 'claude-haiku-5-5', 1000, 500, 0.15);

reset role;
-- 4
select is((select provider from public.ai_usage where id = (select id from ids where name = 'gemini')), 'gemini',
  '主の Gemini の行には provider=gemini が残る');
-- 5
select is((select provider || ' / ' || model from public.ai_usage where id = (select id from ids where name = 'claude')),
  'claude / claude-haiku-5-5',
  '予備の Claude の行には provider=claude と Claude のモデル名が残る');

-- ---------------------------------------------------------------
-- 合計：Claude の分だけ・境目から後ろだけ・全員分
-- ---------------------------------------------------------------
-- owner の Claude の分（今日）と、provider の無い古い形の行
insert into public.ai_usage (user_id, project_id, kind, provider, model, cost_usd) values
  ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft', 'claude', 'claude-haiku-5-5', 0.25),
  ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft', null, 'claude-sonnet-5-5', 0.05),
  ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft', null, 'gemini-2.5-flash', 0.40);
-- 10 日前の Claude の分（今月の合計には入るかもしれないが、今日の合計には入らない）
insert into public.ai_usage (user_id, project_id, kind, provider, model, cost_usd, created_at) values
  ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft', 'claude', 'claude-haiku-5-5', 2.00,
   now() - interval '10 days');

select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 6
select is(public.claude_cost_since(now() - interval '1 day'), 0.45::numeric,
  '境目から後ろの Claude の分だけを全員分足す（0.15 ＋ 0.25 ＋ provider の無い claude の行 0.05）。Gemini の分は入らない');
-- 7
select is(public.claude_cost_since(now() - interval '11 days'), 2.45::numeric,
  '境目を前にすると、その日からの分が入る（10 日前の 2.00 も足す）');
-- 8
select is(public.claude_cost_since(now() + interval '1 minute'), 0::numeric,
  '境目より後ろに行が無ければ 0');
-- 9（大きな金額も頭打ちにしない：お金を守るため多めに数える）
reset role;
insert into public.ai_usage (user_id, project_id, kind, provider, model, cost_usd) values
  ('22222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft', 'claude', 'claude-haiku-5-5', 3.00);
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select is(public.claude_cost_since(now() - interval '1 day'), 3.45::numeric,
  '1 人の分を 1 ドルで頭打ちにしない（実際のクレジットより少なく数えないように）');
-- 10
select is(public.ai_cost_today(), 1.70::numeric,
  '全体の合計（ai_cost_today）はこれまでどおり 1 人 1 日 1 ドルまでで数える（owner 0.70 ＋ member は 3.35 を 1.00 で頭打ち）');

-- ---------------------------------------------------------------
-- 呼べない・正しくない引数
-- ---------------------------------------------------------------
-- 11
select throws_ok($$ select public.claude_cost_since(null) $$, '22023', 'invalid_value',
  '境目が空ならエラー');
-- 12
select lives_ok($$ select public.claude_cost_since(now()) $$, 'ログインしていれば呼べる');

reset role;
select set_config('request.jwt.claims', '', true);
-- 13
select throws_ok($$ select public.claude_cost_since(now()) $$, '28000', 'not_authenticated',
  'ログインしていなければ呼べない（security definer の中で auth.uid() を確かめる）');
-- 14
select ok(not has_function_privilege('public', 'public.claude_cost_since(timestamptz)', 'execute'),
  'public には実行の権限が無い');

select * from finish();
rollback;
