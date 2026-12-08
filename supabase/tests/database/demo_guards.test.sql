-- migration 0020（デモを公開する前の守り）のテスト（pgTAP）
-- 1. 新規登録の hook：匿名は通す、許可した人の一覧のメールは通す、それ以外は断る
-- 2. AI の金額の合計：1 人の 1 日分は 1 ドルまでで数える

begin;
create extension if not exists pgtap with schema extensions;
-- DB にもとからある AI の記録（手元で実際に呼んだ分など）に左右されないよう、このテストの中だけ空にする（最後の rollback で元に戻る）
delete from public.ai_usage;

select plan(10);

-- ---------------------------------------------------------------
-- 1. hook
-- ---------------------------------------------------------------
insert into public.signup_allowlist (email, note) values ('owner@example.com', '本番の利用者');

-- 1
select is(
  public.hook_before_user_created('{"user":{"email":"","is_anonymous":true}}'::jsonb),
  '{}'::jsonb, '匿名（デモの入口）の新規登録は通す');
-- 2
select is(
  public.hook_before_user_created('{"user":{"email":"Owner@Example.com","is_anonymous":false}}'::jsonb),
  '{}'::jsonb, '許可した人の一覧のメールは通す（大文字小文字は無視）');
-- 3
select is(
  (public.hook_before_user_created('{"user":{"email":"someone@example.com","is_anonymous":false}}'::jsonb) -> 'error' ->> 'http_code'),
  '403', '一覧に無いメールの新規登録は 403 で断る');
-- 4
select ok(
  (public.hook_before_user_created('{"user":{"email":"someone@example.com"}}'::jsonb) -> 'error' ->> 'message') ~ 'デモで入る',
  '断るときの言葉は日本語で、デモの入口を案内する');
-- 5
select ok(
  not has_function_privilege('anon', 'public.hook_before_user_created(jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.hook_before_user_created(jsonb)', 'execute')
  and has_function_privilege('supabase_auth_admin', 'public.hook_before_user_created(jsonb)', 'execute'),
  'hook は Supabase Auth（supabase_auth_admin）だけが呼べる');
-- 6
select ok(
  not has_table_privilege('authenticated', 'public.signup_allowlist', 'select')
  and not has_table_privilege('anon', 'public.signup_allowlist', 'select'),
  '許可した人の一覧は画面（anon・authenticated）から読めない');

-- ---------------------------------------------------------------
-- 2. 金額の合計
-- ---------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('11111111-1111-1111-1111-111111111111', 'a@test.local', '{}', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'b@test.local', '{}', 'authenticated', 'authenticated');

create or replace function pg_temp.login(p_user uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;

-- a はふつうに 0.30 ドル、b は自分の行に大きな金額（4.5 ドル×2）を書いた
reset role;
insert into public.ai_usage (user_id, kind, cost_usd) values
  ('11111111-1111-1111-1111-111111111111', 'merge_draft', 0.10),
  ('11111111-1111-1111-1111-111111111111', 'merge_draft', 0.20),
  ('22222222-2222-2222-2222-222222222222', 'merge_draft', 4.50),
  ('22222222-2222-2222-2222-222222222222', 'merge_draft', 4.50);

select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 7
select is(public.ai_cost_today(), 1.30::numeric,
  '全体の合計は、1 人の 1 日分を 1 ドルまでで数える（0.30 ＋ 1.00）');

reset role;
insert into public.ai_usage (user_id, kind, cost_usd)
values ('11111111-1111-1111-1111-111111111111', 'merge_draft', 0.50);
select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 8
select is(public.ai_cost_today(), 1.80::numeric, 'ふつうの人の分は、1 ドルまではそのまま足される（0.80 ＋ 1.00）');

-- 9（昨日の分は数えない）
reset role;
insert into public.ai_usage (user_id, kind, cost_usd, created_at)
values ('11111111-1111-1111-1111-111111111111', 'merge_draft', 0.70, now() - interval '2 days');
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select is(public.ai_cost_today(), 1.80::numeric, '昨日より前の分は数えない');

-- 10
reset role;
select ok(
  (select prosecdef from pg_proc where oid = 'public.ai_cost_today()'::regprocedure)
  and (select proconfig @> array['search_path=""'] from pg_proc where oid = 'public.ai_cost_today()'::regprocedure),
  'ai_cost_today は security definer で search_path を固定したまま');

select * from finish();
rollback;
