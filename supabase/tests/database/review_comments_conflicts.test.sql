-- 反映のお願いの項目ごとのコメントと、ぶつかりを見つける関数のテスト（pgTAP）。migration 20261129000029
-- 3人：owner（プロジェクトを作る）、member（招待される）、stranger（無関係）

begin;
create extension if not exists pgtap with schema extensions;

select plan(22);

insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('11111111-1111-1111-1111-111111111111', 'owner@test.local', '{"display_name":"オーナー"}', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'member@test.local', '{}', 'authenticated', 'authenticated'),
  ('33333333-3333-3333-3333-333333333333', 'stranger@test.local', '{}', 'authenticated', 'authenticated');

create or replace function pg_temp.login(p_user uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;

-- owner のプロジェクト：項目 2 つ（X・Y）、話し合い 3 つ
select pg_temp.login('11111111-1111-1111-1111-111111111111');
insert into public.projects (id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'ぶつかりのテスト');
select public.add_member_by_email('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'member@test.local');
insert into public.main_items (id, project_id, kind, title, body)
values
  ('b1b1b1b1-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'task', '料金を決める', 'もとの本文'),
  ('b2b2b2b2-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'decision', '別の項目', '');
insert into public.branches (id, project_id, title)
values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '料金の相談 1'),
  ('c2c2c2c2-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '料金の相談 2'),
  ('c3c3c3c3-0000-0000-0000-000000000003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '別の相談');

-- member：反映のお願い 3 つ。1 と 2 は同じ項目 X を変える・終える。3 は別の項目 Y を変える
select pg_temp.login('22222222-2222-2222-2222-222222222222');
insert into public.merge_requests (id, branch_id)
values
  ('f1f1f1f1-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001'),
  ('f2f2f2f2-0000-0000-0000-000000000002', 'c2c2c2c2-0000-0000-0000-000000000002'),
  ('f3f3f3f3-0000-0000-0000-000000000003', 'c3c3c3c3-0000-0000-0000-000000000003');
insert into public.merge_request_items (id, merge_request_id, op, target_main_item_id, title)
values
  ('91919191-0000-0000-0000-000000000001', 'f1f1f1f1-0000-0000-0000-000000000001', 'update',
   'b1b1b1b1-0000-0000-0000-000000000001', '料金は 1000 円'),
  ('93939393-0000-0000-0000-000000000003', 'f3f3f3f3-0000-0000-0000-000000000003', 'update',
   'b2b2b2b2-0000-0000-0000-000000000002', '別の項目を直す');
insert into public.merge_request_items (id, merge_request_id, op, target_main_item_id, conclusion)
values
  ('92929292-0000-0000-0000-000000000002', 'f2f2f2f2-0000-0000-0000-000000000002', 'close',
   'b1b1b1b1-0000-0000-0000-000000000001', '料金は決めないことにした');
-- 足すだけの項目はぶつからない
insert into public.merge_request_items (merge_request_id, op, kind, title)
values ('f3f3f3f3-0000-0000-0000-000000000003', 'add', 'task', '新しいやること');

-- ---------------------------------------------------------------
-- ぶつかり
-- ---------------------------------------------------------------
-- 1
select is(
  (select count(*)::int from public.merge_request_conflicts('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')),
  2, 'メンバーには、同じ項目 X を変える・終える 2 件がぶつかりとして見える');
-- 2
select is(
  (select array_agg(distinct main_item_id::text) from public.merge_request_conflicts('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')),
  array['b1b1b1b1-0000-0000-0000-000000000001'], 'ぶつかる項目は X だけ（Y を変えるのは 1 件だけ・足すはぶつからない）');
-- 3
select is(
  (select array_agg(op::text order by op::text) from public.merge_request_conflicts('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')),
  array['close', 'update'], 'どう変えようとしているか（変える・終える）も返す');

-- 4
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select is(
  (select count(*)::int from public.merge_request_conflicts('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')),
  0, '部外者には何も見えない');
-- 5
select is(
  (select count(*)::int from public.merge_request_changed_since('f1f1f1f1-0000-0000-0000-000000000001')),
  0, '部外者には先に反映された変更も見えない');

-- owner が 2 を見送ると、ぶつかりは消える
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select public.reject_merge_request('f2f2f2f2-0000-0000-0000-000000000002');
-- 6
select is(
  (select count(*)::int from public.merge_request_conflicts('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')),
  0, '見送った反映のお願いはぶつかりに数えない');

-- 新しく 4（話し合い 2 で作り直す）も X を変える。4 を作ったのは 1 より後
select pg_temp.login('22222222-2222-2222-2222-222222222222');
insert into public.merge_requests (id, branch_id)
values ('f4f4f4f4-0000-0000-0000-000000000004', 'c2c2c2c2-0000-0000-0000-000000000002');
insert into public.merge_request_items (id, merge_request_id, op, target_main_item_id, title)
values ('94949494-0000-0000-0000-000000000004', 'f4f4f4f4-0000-0000-0000-000000000004', 'update',
        'b1b1b1b1-0000-0000-0000-000000000001', '料金は 2000 円');
-- 7
select is(
  (select count(distinct merge_request_id)::int from public.merge_request_conflicts('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')),
  2, '下書きどうしでもぶつかりになる');

-- 1 と 4 を 1 分前に作ったことにする（同じトランザクションの中では now() が同じため）
reset role;
update public.merge_requests set created_at = now() - interval '1 minute'
where id in ('f1f1f1f1-0000-0000-0000-000000000001', 'f4f4f4f4-0000-0000-0000-000000000004');
-- 項目を作ったときの変わった記録は、さらに前のこと
update public.main_history set created_at = now() - interval '2 minutes'
where main_item_id in ('b1b1b1b1-0000-0000-0000-000000000001', 'b2b2b2b2-0000-0000-0000-000000000002');

-- 8
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select is(
  (select count(*)::int from public.merge_request_changed_since('f4f4f4f4-0000-0000-0000-000000000004')),
  0, 'まだだれも反映していなければ、先に反映された変更は無い');

-- owner が 1 を反映する
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select public.open_merge_request('f1f1f1f1-0000-0000-0000-000000000001');
select public.merge_merge_request('f1f1f1f1-0000-0000-0000-000000000001');

select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 9
select is(
  (select count(*)::int from public.merge_request_conflicts('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')),
  0, '反映したあとは、ぶつかりではなくなる');
-- 10
select is(
  (select array_agg(distinct coalesce(by_merge_request_id::text, '直接')) from public.merge_request_changed_since('f4f4f4f4-0000-0000-0000-000000000004')),
  array['f1f1f1f1-0000-0000-0000-000000000001'], 'あとから反映する側には、先に反映された変更（どの反映のお願いか）が見える');
-- 11
select is(
  (select count(*)::int from public.merge_request_changed_since('f3f3f3f3-0000-0000-0000-000000000003')),
  0, '別の項目を変える反映のお願いには、先に反映された変更は出ない');

-- ---------------------------------------------------------------
-- コメント
-- ---------------------------------------------------------------
-- 12
select lives_ok($$
  insert into public.merge_request_item_comments (merge_request_item_id, body)
  values ('94949494-0000-0000-0000-000000000004', '2000 円は高くないですか')
$$, 'メンバーは進めている反映のお願いの項目にコメントを付けられる');
-- 13
select is(
  (select user_id::text from public.merge_request_item_comments where body = '2000 円は高くないですか'),
  '22222222-2222-2222-2222-222222222222', '書いた人は自分になる');
-- 14
select throws_ok($$
  insert into public.merge_request_item_comments (merge_request_item_id, body, user_id)
  values ('94949494-0000-0000-0000-000000000004', 'なりすまし', '11111111-1111-1111-1111-111111111111')
$$, '42501', null, '書いた人を自分以外にはできない');
-- 15
select throws_ok($$
  insert into public.merge_request_item_comments (merge_request_item_id, body)
  values ('94949494-0000-0000-0000-000000000004', '   ')
$$, '23514', null, '空のコメントは付けられない');
-- 16
select throws_ok($$
  insert into public.merge_request_item_comments (merge_request_item_id, body)
  values ('91919191-0000-0000-0000-000000000001', '反映したあと')
$$, '42501', null, '反映ずみの反映のお願いの項目にはコメントを付けられない');

-- 17
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select is(
  (select count(*)::int from public.merge_request_item_comments where merge_request_item_id = '94949494-0000-0000-0000-000000000004'),
  1, 'ほかのメンバー（owner）にもコメントが見える');

-- 18
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select is((select count(*)::int from public.merge_request_item_comments), 0, '部外者にはコメントが見えない');
-- 19
select throws_ok($$
  insert into public.merge_request_item_comments (merge_request_item_id, body)
  values ('94949494-0000-0000-0000-000000000004', '部外者のコメント')
$$, '42501', null, '部外者はコメントを付けられない');

-- 20
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select throws_ok($$
  update public.merge_request_item_comments set body = '書き換え'
$$, '42501', null, 'コメントは書き換えられない（権限が無い）');
-- 21
select ok(
  not has_table_privilege('authenticated', 'public.merge_request_item_comments', 'delete')
  and not has_table_privilege('anon', 'public.merge_request_item_comments', 'select'),
  'コメントは消せない・ログインしていない人は読めない');

-- 22：書いた人が退会しても、コメントは残る（書いた人は null）
reset role;
delete from auth.users where id = '22222222-2222-2222-2222-222222222222';
select is(
  (select count(*)::int from public.merge_request_item_comments where user_id is null and body = '2000 円は高くないですか'),
  1, '書いた人が退会しても、コメントは残る');

select * from finish();
rollback;
