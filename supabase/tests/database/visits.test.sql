-- 前回プロジェクトを見た時刻（project_visits と touch_project_visit）のテスト（pgTAP）
-- 3人：owner（プロジェクトを作る）、member（招待される）、stranger（無関係）

begin;
create extension if not exists pgtap with schema extensions;

select plan(18);

insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('11111111-1111-1111-1111-111111111111', 'owner@test.local', '{}', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'member@test.local', '{}', 'authenticated', 'authenticated'),
  ('33333333-3333-3333-3333-333333333333', 'stranger@test.local', '{}', 'authenticated', 'authenticated');

create or replace function pg_temp.login(p_user uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;

select pg_temp.login('11111111-1111-1111-1111-111111111111');
insert into public.projects (id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '前回からのテスト');
select public.add_member_by_email('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'member@test.local');

-- ---------------------------------------------------------------
-- 作りの確認
-- ---------------------------------------------------------------
reset role;
select ok(
  (select c.relrowsecurity from pg_class c where c.oid = 'public.project_visits'::regclass),
  'project_visits は RLS が有効'
);
select ok(
  (select p.prosecdef and p.proconfig @> array['search_path=""']
   from pg_proc p where p.oid = 'public.touch_project_visit(uuid)'::regprocedure),
  'touch_project_visit は security definer で search_path を固定している'
);

-- ---------------------------------------------------------------
-- 前回の時刻を返して、今に更新する
-- ---------------------------------------------------------------
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select is(
  public.touch_project_visit('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  null::timestamptz,
  '初めて開いたときは null が返る'
);
select is(
  (select count(*)::int from public.project_visits
   where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  1,
  '初めて開くと自分の行ができる'
);

-- 前回の時刻を昔にしておく（テストのトランザクションの中では now() が変わらないため）
reset role;
update public.project_visits set last_seen_at = '2026-11-27 23:10:00+09'
where user_id = '11111111-1111-1111-1111-111111111111';

select pg_temp.login('11111111-1111-1111-1111-111111111111');
select is(
  public.touch_project_visit('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  '2026-11-27 23:10:00+09'::timestamptz,
  '2 回目は前回の時刻が返る'
);
select is(
  (select last_seen_at from public.project_visits
   where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  now(),
  '呼んだあとは今の時刻に更新されている'
);
select is(
  public.touch_project_visit('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  now(),
  '続けて呼ぶと、さっき更新した時刻が返る'
);

-- 時刻は戻さない
reset role;
update public.project_visits set last_seen_at = now() + interval '1 hour'
where user_id = '11111111-1111-1111-1111-111111111111';
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select public.touch_project_visit('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
select is(
  (select last_seen_at from public.project_visits
   where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  now() + interval '1 hour',
  '保存されている時刻より前には戻さない'
);

-- ---------------------------------------------------------------
-- 自分の行だけ
-- ---------------------------------------------------------------
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select is(
  (select count(*)::int from public.project_visits),
  0,
  'member には owner の行が見えない'
);
select is(
  public.touch_project_visit('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  null::timestamptz,
  'member の前回は owner と別（初めてなので null）'
);
select is(
  (select count(*)::int from public.project_visits),
  1,
  'member に見えるのは自分の行だけ'
);

-- 直接は書けない（書くのは RPC だけ）
select throws_ok($$
  insert into public.project_visits (project_id, user_id, last_seen_at)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222', now())
$$, '42501', null, '自分の行でも直接は入れられない');
select throws_ok($$
  update public.project_visits set last_seen_at = now() - interval '1 day'
$$, '42501', null, '自分の行でも直接は書き換えられない');
select throws_ok($$
  delete from public.project_visits
$$, '42501', null, '自分の行でも直接は消せない');

-- ---------------------------------------------------------------
-- メンバーでない人・ログインしていない人
-- ---------------------------------------------------------------
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select throws_ok($$
  select public.touch_project_visit('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')
$$, 'P0002', 'not_found', 'メンバーでない人は not_found（プロジェクトがあるかも見せない）');

select set_config('request.jwt.claims', '', true);
select throws_ok($$
  select public.touch_project_visit('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')
$$, '28000', 'not_authenticated', 'ログインしていなければ not_authenticated');

reset role;
set local role anon;
select throws_ok($$
  select public.touch_project_visit('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')
$$, '42501', null, 'anon は RPC を呼べない');

-- ---------------------------------------------------------------
-- メンバーから外れたら行も消える
-- ---------------------------------------------------------------
reset role;
select pg_temp.login('11111111-1111-1111-1111-111111111111');
delete from public.project_members
where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  and user_id = '22222222-2222-2222-2222-222222222222';
reset role;
select is(
  (select count(*)::int from public.project_visits
   where user_id = '22222222-2222-2222-2222-222222222222'),
  0,
  'メンバーから外れると、その人の行も消える'
);

select * from finish();
rollback;
