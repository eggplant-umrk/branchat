-- ユーザーの削除のテスト（pgTAP）。migration 20261128000012_user_deletion
-- 5人：owner（プロジェクトを作ってマージする）、poster（ブランチ・発言・マージ依頼を作る）、
--       early（先に入ったメンバー）、late（後から入ったメンバー）、stranger（無関係。自分のプロジェクトを持つ）

begin;
create extension if not exists pgtap with schema extensions;

select plan(30);

-- ---------------------------------------------------------------
-- 準備
-- ---------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('11111111-1111-1111-1111-111111111111', 'owner@test.local', '{}', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'poster@test.local', '{}', 'authenticated', 'authenticated'),
  ('33333333-3333-3333-3333-333333333333', 'early@test.local', '{}', 'authenticated', 'authenticated'),
  ('44444444-4444-4444-4444-444444444444', 'late@test.local', '{}', 'authenticated', 'authenticated'),
  ('99999999-9999-9999-9999-999999999999', 'stranger@test.local', '{}', 'authenticated', 'authenticated');

create or replace function pg_temp.login(p_user uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;

-- owner：プロジェクトを作り、3人を招待し、項目を作る
select pg_temp.login('11111111-1111-1111-1111-111111111111');
insert into public.projects (id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '削除のテスト');
select public.add_member_by_email('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'poster@test.local');
select public.add_member_by_email('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'early@test.local');
select public.add_member_by_email('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'late@test.local');
insert into public.main_items (id, project_id, kind, title, assignee_id, ball_holder_id)
values ('b1b1b1b1-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'task', '見積もりを出す',
        '22222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222');

-- 入った順をはっきりさせる（同じトランザクションの中では now() が同じになるため）
reset role;
update public.project_members set created_at = now() - interval '2 days'
where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and user_id = '33333333-3333-3333-3333-333333333333';
update public.project_members set created_at = now() - interval '1 day'
where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and user_id = '44444444-4444-4444-4444-444444444444';

-- poster：ブランチを作って発言し、マージ依頼を出す
select pg_temp.login('22222222-2222-2222-2222-222222222222');
insert into public.branches (id, project_id, title)
values ('c1c1c1c1-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '見積もりの相談');
insert into public.messages (id, branch_id, body)
values ('a1a1a1a1-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', '来週までに出します');
insert into public.merge_requests (id, branch_id)
values ('f1f1f1f1-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001');
insert into public.merge_request_items (merge_request_id, op, kind, title)
values ('f1f1f1f1-0000-0000-0000-000000000001', 'add', 'decision', '見積もりは来週');
select public.open_merge_request('f1f1f1f1-0000-0000-0000-000000000001');

-- owner：マージし、項目をその場で完了にする（履歴に「変えた人」が残る）
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select public.merge_merge_request('f1f1f1f1-0000-0000-0000-000000000001');
select public.quick_update_main_item('b1b1b1b1-0000-0000-0000-000000000001', p_status => 'done');

-- stranger：自分のプロジェクト
select pg_temp.login('99999999-9999-9999-9999-999999999999');
insert into public.projects (id, name) values ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'stranger のプロジェクト');

reset role;

-- ---------------------------------------------------------------
-- 作りの確認
-- ---------------------------------------------------------------
-- 1
select is(
  (select count(*)::int from pg_constraint c
   where c.contype = 'f' and c.confrelid = 'public.profiles'::regclass and c.confdeltype = 'a'),
  0,
  'profiles を参照する外部キーに、on delete の指定が無いもの（消せなくなるもの）は残っていない'
);
-- 2
select ok(
  (select p.prosecdef and p.proconfig @> array['search_path=""']
   from pg_proc p where p.oid = 'public.handle_owner_left()'::regprocedure),
  'handle_owner_left は security definer で search_path を固定している'
);

-- ---------------------------------------------------------------
-- 発言・ブランチ・マージ依頼を作った人を消す
-- ---------------------------------------------------------------
-- 3
select lives_ok($$ delete from auth.users where id = '22222222-2222-2222-2222-222222222222' $$,
  '発言・ブランチ作成・マージ依頼をした人を auth.users から消せる');
-- 4
select ok(
  (select user_id is null from public.messages where id = 'a1a1a1a1-0000-0000-0000-000000000001'),
  '発言は消えずに残り、発言した人は null になる'
);
-- 5
select is((select body from public.messages where id = 'a1a1a1a1-0000-0000-0000-000000000001'),
  '来週までに出します', '発言の本文はそのまま');
-- 6
select ok(
  (select created_by is null from public.branches where id = 'c1c1c1c1-0000-0000-0000-000000000001'),
  'ブランチは残り、作った人は null になる'
);
-- 7
select is(
  (select row(created_by is null, merged_by, status)::text from public.merge_requests
   where id = 'f1f1f1f1-0000-0000-0000-000000000001'),
  row(true, '11111111-1111-1111-1111-111111111111'::uuid, 'merged'::public.merge_request_status)::text,
  'マージ依頼は残り、作った人だけ null になる（マージした人と状態はそのまま）'
);
-- 8
select ok(
  (select assignee_id is null and ball_holder_id is null from public.main_items
   where id = 'b1b1b1b1-0000-0000-0000-000000000001'),
  '担当・ボールを持つ人だった項目は、その欄だけ null になる'
);
-- 9
select is(
  (select string_agg(user_id::text || ':' || role::text, ',' order by user_id) from public.project_members
   where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  '11111111-1111-1111-1111-111111111111:owner,33333333-3333-3333-3333-333333333333:member,44444444-4444-4444-4444-444444444444:member',
  '消した人はメンバーから外れ、ほかの人の役割は変わらない'
);

-- 10
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select ok(
  (select user_id is null from public.messages where id = 'a1a1a1a1-0000-0000-0000-000000000001'),
  'メンバーには、消えた人の発言が null の発言者のまま見える'
);
-- 11
select lives_ok($$
  insert into public.messages (branch_id, body) values ('c1c1c1c1-0000-0000-0000-000000000001', '引き継ぎます')
$$, 'メンバーは、消えた人が作ったブランチにこれまで通り発言できる');
-- 12
select throws_ok($$
  insert into public.messages (branch_id, user_id, body)
  values ('c1c1c1c1-0000-0000-0000-000000000001', null, '名無しで書く')
$$, '42501', null, '発言者を null にして新しく書くことはできない（null の行はだれのものでもない）');
-- 13
select throws_ok($$
  insert into public.branches (project_id, title, created_by)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '名無しのブランチ', null)
$$, '42501', null, '作った人を null にしてブランチを作ることはできない');

-- ---------------------------------------------------------------
-- プロジェクトを作ってマージした owner を消す
-- ---------------------------------------------------------------
reset role;
-- 14
select lives_ok($$ delete from auth.users where id = '11111111-1111-1111-1111-111111111111' $$,
  'プロジェクトを作ってマージした owner を auth.users から消せる');
-- 15
select ok(
  (select created_by is null from public.projects where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  'プロジェクトは残り、作った人は null になる'
);
-- 16
select is(
  (select row(merged_by is null, merged_at is not null, status)::text from public.merge_requests
   where id = 'f1f1f1f1-0000-0000-0000-000000000001'),
  row(true, true, 'merged'::public.merge_request_status)::text,
  'マージした人は null になり、マージした時刻と状態は残る'
);
-- 17
select is(
  (select count(*)::int from public.main_history where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  3,
  'main の変更履歴は消えない（手で作った 1 件・マージの 1 件・手での変更の 1 件）'
);
-- 18
select is(
  (select count(*)::int from public.main_history
   where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and manual and changed_by is null),
  2,
  '手での変更の履歴（作ったとき・さばいたとき）は、変えた人が null になって残る'
);
-- 19
select is(
  (select string_agg(user_id::text || ':' || role::text, ',' order by user_id) from public.project_members
   where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  '33333333-3333-3333-3333-333333333333:owner,44444444-4444-4444-4444-444444444444:member',
  'owner がいなくなったので、一番前から入っているメンバーが owner になる（後から入った人は member のまま）'
);

-- 20
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select ok(public.is_project_owner('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  '繰り上がった人は owner の操作ができる');
-- 21
select is((select count(*)::int from public.projects where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  1, '繰り上がった人には、作った人が null のプロジェクトがこれまで通り見える');

-- 22
select pg_temp.login('44444444-4444-4444-4444-444444444444');
select ok(not public.is_project_owner('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  '後から入ったメンバーは owner にならない');
-- 23
select is((select count(*)::int from public.messages), 2,
  '残ったメンバーには、消えた人の発言も含めてブランチの発言が見える');

-- 24
select pg_temp.login('99999999-9999-9999-9999-999999999999');
select is((select count(*)::int from public.projects), 1,
  '部外者には、作った人が null になったプロジェクトも見えない（自分のものだけ）');
-- 25
select is((select count(*)::int from public.messages), 0,
  '部外者には、発言者が null の発言も見えない');
-- 26
select ok(public.is_project_owner('dddddddd-dddd-dddd-dddd-dddddddddddd'),
  '部外者の自分のプロジェクトの権限は変わらない');

-- ---------------------------------------------------------------
-- プロジェクトごと消すとき・メンバーが残らないとき
-- ---------------------------------------------------------------
-- 27
select lives_ok($$ delete from public.projects where id = 'dddddddd-dddd-dddd-dddd-dddddddddddd' $$,
  'owner は自分のプロジェクトをこれまで通り消せる（owner を繰り上げる仕組みは邪魔をしない）');

reset role;
delete from auth.users
where id in ('33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444');
-- 28
select is(
  (select row(count(*), bool_and(created_by is null))::text from public.projects
   where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  row(1::bigint, true)::text,
  'メンバーがだれも残らなくても、プロジェクトは自動では消さない'
);
-- 29
select is(
  (select count(*)::int from public.project_members where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  0,
  'メンバーはいなくなる'
);
-- 30
select is(
  (select count(*)::int from public.messages where branch_id = 'c1c1c1c1-0000-0000-0000-000000000001'),
  2,
  '全員が消えても発言は残る'
);

select * from finish();
rollback;
