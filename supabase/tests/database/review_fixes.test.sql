-- レビューの指摘（第2周）の確認（pgTAP）。npm run db:test／npm run db:test:pglite で流す。
-- 3人：owner（プロジェクトを作る）、member（招待される）、stranger（無関係）

begin;
create extension if not exists pgtap with schema extensions;

select plan(43);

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
insert into public.main_items (id, project_id, kind, title)
values ('b1b1b1b1-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'task', '料金を決める');
insert into public.branches (id, project_id, title)
values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '料金の相談'),
  ('c2c2c2c2-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '別の相談'),
  ('c3c3c3c3-0000-0000-0000-000000000003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '三つめの相談');

-- ---------------------------------------------------------------
-- 指摘1：項目は draft のときだけ足す・直す・消すができる
-- ---------------------------------------------------------------
select pg_temp.login('22222222-2222-2222-2222-222222222222');
insert into public.merge_requests (id, branch_id)
values ('f1f1f1f1-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001');

-- 1
select lives_ok($$
  insert into public.merge_request_items (id, merge_request_id, op, kind, title)
  values ('91919191-0000-0000-0000-000000000001', 'f1f1f1f1-0000-0000-0000-000000000001', 'add', 'task', '最初の項目');
  insert into public.merge_request_items (id, merge_request_id, op, kind, title)
  values ('91919191-0000-0000-0000-000000000002', 'f1f1f1f1-0000-0000-0000-000000000001', 'add', 'task', '二つめの項目')
$$, 'draft のマージ依頼には項目を足せる');

select public.open_merge_request('f1f1f1f1-0000-0000-0000-000000000001');

-- 2
select throws_ok($$
  insert into public.merge_request_items (merge_request_id, op, kind, title)
  values ('f1f1f1f1-0000-0000-0000-000000000001', 'add', 'task', 'レビュー中に足す')
$$, '55000', 'merge_request_locked', 'open のマージ依頼には項目を足せない');
-- 3
select throws_ok($$
  update public.merge_request_items set title = 'レビュー中に書き換え'
  where id = '91919191-0000-0000-0000-000000000001'
$$, '55000', 'merge_request_locked', 'open のマージ依頼の項目は直せない');
-- 4
select throws_ok($$
  delete from public.merge_request_items where id = '91919191-0000-0000-0000-000000000002'
$$, '55000', 'merge_request_locked', 'open のマージ依頼の項目は消せない');

-- 5（owner でも同じ）
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select throws_ok($$
  update public.merge_request_items set title = 'owner が書き換え'
  where id = '91919191-0000-0000-0000-000000000001'
$$, '55000', 'merge_request_locked', 'owner でも open のマージ依頼の項目は直せない');

-- ---------------------------------------------------------------
-- 指摘2：branches.state は RPC の中でだけ merge_pending・merged になる
-- ---------------------------------------------------------------
-- 6
select is((select state::text from public.branches where id = 'c1c1c1c1-0000-0000-0000-000000000001'),
  'merge_pending', 'open_merge_request はこの決まりの中でブランチを merge_pending にできる');
-- 7
select is(coalesce(current_setting('branchchat.allow_state', true), ''), '',
  'RPC が終わると、状態を書くための設定は下りている');

select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 8
select throws_ok($$
  update public.branches set state = 'merged' where id = 'c2c2c2c2-0000-0000-0000-000000000002'
$$, '42501', 'state_not_allowed', 'member はブランチを直接 merged にできない');
-- 9
select throws_ok($$
  update public.branches set state = 'merge_pending' where id = 'c2c2c2c2-0000-0000-0000-000000000002'
$$, '42501', 'state_not_allowed', 'member はブランチを直接 merge_pending にできない');
-- 10
select throws_ok($$
  insert into public.branches (project_id, title, state)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'はじめからマージ済み', 'merged')
$$, '42501', null, 'merged の状態でブランチを作れない');
-- （migration 0013 から state の列はそもそも入れられないので、state_not_allowed より先に列の権限で 42501 になる）
-- 11
select lives_ok($$
  update public.branches set state = 'closed' where id = 'c2c2c2c2-0000-0000-0000-000000000002';
  update public.branches set state = 'stale' where id = 'c2c2c2c2-0000-0000-0000-000000000002';
  update public.branches set state = 'discussing' where id = 'c2c2c2c2-0000-0000-0000-000000000002'
$$, 'discussing・stale・closed へは手で変えられる');
-- 12
select lives_ok($$
  update public.branches set title = '料金の相談（改題）' where id = 'c1c1c1c1-0000-0000-0000-000000000001'
$$, 'open のマージ依頼があっても、状態以外（題名）は直せる');
-- 13
select throws_ok($$
  update public.branches set state = 'discussing' where id = 'c1c1c1c1-0000-0000-0000-000000000001'
$$, '55000', 'merge_request_open', 'open のマージ依頼があるあいだは、議論中に戻せない');

select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 14
select throws_ok($$
  update public.branches set state = 'closed' where id = 'c1c1c1c1-0000-0000-0000-000000000001'
$$, '55000', 'merge_request_open', 'owner でも、open のマージ依頼があるあいだはクローズにできない');
-- 15
select is((public.merge_merge_request('f1f1f1f1-0000-0000-0000-000000000001') ->> 'status'),
  'merged', 'merge_merge_request はこの決まりの中で動く');
-- 16
select is((select state::text from public.branches where id = 'c1c1c1c1-0000-0000-0000-000000000001'),
  'merged', 'マージするとブランチは merged');

-- reject：open → rejected でブランチは議論中に戻る
select pg_temp.login('22222222-2222-2222-2222-222222222222');
insert into public.merge_requests (id, branch_id)
values ('f3f3f3f3-0000-0000-0000-000000000003', 'c3c3c3c3-0000-0000-0000-000000000003');
insert into public.merge_request_items (merge_request_id, op, kind, title)
values ('f3f3f3f3-0000-0000-0000-000000000003', 'add', 'task', '却下される項目');
select public.open_merge_request('f3f3f3f3-0000-0000-0000-000000000003');
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select public.reject_merge_request('f3f3f3f3-0000-0000-0000-000000000003');
-- 17
select is((select state::text from public.branches where id = 'c3c3c3c3-0000-0000-0000-000000000003'),
  'discussing', 'reject_merge_request はこの決まりの中でブランチを議論中に戻せる');

-- ---------------------------------------------------------------
-- 指摘3：ai_usage は自分の行だけ読める・入れられる
-- ---------------------------------------------------------------
select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 18
select lives_ok($$
  insert into public.ai_usage (user_id, project_id, kind)
  values ('22222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft')
$$, 'メンバーは自分の名前で AI の利用を記録できる');
-- 19
select throws_ok($$
  insert into public.ai_usage (user_id, project_id, kind)
  values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft')
$$, '42501', null, '他人の名前では記録できない');
-- 20
select throws_ok($$
  insert into public.ai_usage (project_id, kind, created_at)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft', now() - interval '2 days')
$$, '42501', null, 'created_at は指定できない（昔の日付にして数から外せない）');
-- 21
select throws_ok($$
  update public.ai_usage set kind = 'meeting_candidates'
$$, '42501', null, '記録は直せない');
-- 22
select throws_ok($$
  delete from public.ai_usage
$$, '42501', null, '記録は消せない');

select pg_temp.login('33333333-3333-3333-3333-333333333333');
-- 23
select throws_ok($$
  insert into public.ai_usage (project_id, kind)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'merge_draft')
$$, '42501', null, 'メンバーでないプロジェクトの名前では記録できない');
-- 24
select is((select count(*)::int from public.ai_usage), 0, '他人の記録は見えない');

select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 25
select is((select count(*)::int from public.ai_usage), 1, '自分の記録は見える');

-- ---------------------------------------------------------------
-- 指摘6：議事録の取り込み（import_meeting）
-- ---------------------------------------------------------------
create temp table imported (id uuid);
grant all on imported to authenticated;

-- 26
select lives_ok($$
  insert into imported
  select public.import_meeting('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '  11月の定例  ',
    'b1b1b1b1-0000-0000-0000-000000000001', array['一通目', '二通目', '三通目'])
$$, 'member は議事録を取り込める');
-- 27
select is((select b.origin::text || '/' || b.title || '/' || b.state::text || '/' || b.created_by::text
  from public.branches b where b.id = (select id from imported)),
  'meeting/11月の定例/discussing/22222222-2222-2222-2222-222222222222',
  'ブランチは議事録として、取り込んだ人の名前で作られる（題名の前後の空白は落とす）');
-- 28
select is((select parent_main_item_id from public.branches where id = (select id from imported)),
  'b1b1b1b1-0000-0000-0000-000000000001'::uuid, '親の main 項目が入る');
-- 29
select is((select array_agg(body order by created_at, id) from public.messages where branch_id = (select id from imported)),
  array['一通目', '二通目', '三通目'], 'メッセージは渡した順に並ぶ');
-- 30
select is((select count(distinct created_at)::int from public.messages where branch_id = (select id from imported)),
  3, 'created_at は 1 件ずつずれている');
-- 31
select is((select count(*)::int from public.messages
  where branch_id = (select id from imported) and user_id = '22222222-2222-2222-2222-222222222222'),
  3, 'メッセージは取り込んだ人の名前で入る');

-- 32：途中の 1 通が長すぎると、ブランチもメッセージも残らない
select is((select count(*)::int from public.branches where title = '途中で失敗する会議'), 0, '（前提）まだ無い');
-- 33
select throws_ok(format($f$
  select public.import_meeting('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '途中で失敗する会議', null,
    array['一通目', %L, '三通目'])
$f$, repeat('あ', 10001)), '23514', null, '1 万文字を超える通があると失敗する');
-- 34
select is((select count(*)::int from public.branches where title = '途中で失敗する会議'), 0,
  '失敗したときはブランチも残らない（1 つのトランザクション）');
-- 35
select throws_ok($$
  select public.import_meeting('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '空', null, array[]::text[])
$$, '22023', 'no_chunks', '本文が無ければ取り込めない');
-- 36
select throws_ok($$
  select public.import_meeting('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '大きすぎる', null,
    array_fill(repeat('あ', 10000), array[23]))
$$, '22023', 'too_large', '大きすぎる議事録は取り込めない');

select pg_temp.login('33333333-3333-3333-3333-333333333333');
-- 37
select throws_ok($$
  select public.import_meeting('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '部外者の会議', null, array['本文'])
$$, 'P0002', 'not_found', 'メンバーでないプロジェクトには取り込めない');
insert into public.projects (id, name) values ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'stranger のプロジェクト');
-- 38
select throws_ok($$
  select public.import_meeting('dddddddd-dddd-dddd-dddd-dddddddddddd', '別プロジェクトの親', 'b1b1b1b1-0000-0000-0000-000000000001', array['本文'])
$$, '23514', 'parent_not_in_project', '親の main 項目は同じプロジェクトのものだけ');

-- ---------------------------------------------------------------
-- 指摘7：マージ済み・クローズのブランチでは新しいマージ依頼を作れない
-- ---------------------------------------------------------------
select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 39
select throws_ok($$
  insert into public.merge_requests (branch_id) values ('c1c1c1c1-0000-0000-0000-000000000001')
$$, '55000', 'branch_closed', 'マージ済みのブランチには新しいマージ依頼を作れない');
update public.branches set state = 'closed' where id = 'c2c2c2c2-0000-0000-0000-000000000002';
-- 40
select throws_ok($$
  insert into public.merge_requests (branch_id) values ('c2c2c2c2-0000-0000-0000-000000000002')
$$, '55000', 'branch_closed', 'クローズのブランチには新しいマージ依頼を作れない');
update public.branches set state = 'discussing' where id = 'c2c2c2c2-0000-0000-0000-000000000002';
-- 41
select lives_ok($$
  insert into public.merge_requests (branch_id) values ('c2c2c2c2-0000-0000-0000-000000000002')
$$, '議論中に戻したブランチには作れる');
-- 42：下書きのあとでブランチをクローズしたら、open にできない
insert into public.merge_requests (id, branch_id)
values ('f6f6f6f6-0000-0000-0000-000000000006', 'c3c3c3c3-0000-0000-0000-000000000003');
insert into public.merge_request_items (merge_request_id, op, kind, title)
values ('f6f6f6f6-0000-0000-0000-000000000006', 'add', 'task', 'クローズ後に出す項目');
update public.branches set state = 'closed' where id = 'c3c3c3c3-0000-0000-0000-000000000003';
select throws_ok($$ select public.open_merge_request('f6f6f6f6-0000-0000-0000-000000000006') $$,
  '55000', 'branch_closed', 'クローズのブランチのマージ依頼は open にできない');

reset role;
select set_config('request.jwt.claims', '', true);
-- 43
select throws_ok($$
  select public.import_meeting('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '未ログイン', null, array['本文'])
$$, '28000', 'not_authenticated', 'ログインしていなければ取り込めない');

select * from finish();
rollback;
