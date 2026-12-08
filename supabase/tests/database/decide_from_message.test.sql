-- 発言から「決まったことにする」（decide_from_message）と、中身の変わらない「変える」を断るテスト（pgTAP）
-- 3人：owner（プロジェクトを作る）、member（招待される）、stranger（無関係。自分のプロジェクトを持つ）

begin;
create extension if not exists pgtap with schema extensions;

select plan(36);

insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('11111111-1111-1111-1111-111111111111', 'owner@test.local', '{}', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'member@test.local', '{}', 'authenticated', 'authenticated'),
  ('33333333-3333-3333-3333-333333333333', 'stranger@test.local', '{}', 'authenticated', 'authenticated');

create or replace function pg_temp.login(p_user uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;

-- owner のプロジェクト：項目 3 つ（open 2・done 1）、話し合い 1 つ、発言 4 つ
select pg_temp.login('11111111-1111-1111-1111-111111111111');
insert into public.projects (id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '近道のテスト');
select public.add_member_by_email('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'member@test.local');
insert into public.main_items (id, project_id, kind, title, body)
values
  ('b1000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'decision', '料金は月額 800 円', ''),
  ('b1000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'task', '見積もりを出す', 'もとの本文');
insert into public.branches (id, project_id, title)
values
  ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '料金の相談'),
  ('c1000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '見積もりの相談');
insert into public.messages (id, branch_id, body)
values
  ('a1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', '月額 1000 円にしましょう'),
  ('a1000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000001', 'やはり 1200 円で'),
  ('a1000000-0000-0000-0000-000000000003', 'c1000000-0000-0000-0000-000000000001', 'もう 1 つの発言'),
  ('a1000000-0000-0000-0000-000000000004', 'c1000000-0000-0000-0000-000000000002', '見積もりは来週');

-- stranger のプロジェクトと項目
select pg_temp.login('33333333-3333-3333-3333-333333333333');
insert into public.projects (id, name) values ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'stranger のプロジェクト');
insert into public.main_items (id, project_id, kind, title)
values ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'dddddddd-dddd-dddd-dddd-dddddddddddd', 'task', '他人の項目');

-- ---------------------------------------------------------------
-- 作りの確認
-- ---------------------------------------------------------------
reset role;
-- 1
select ok(
  (select p.prosecdef and p.proconfig @> array['search_path=""']
   from pg_proc p
   where p.oid = 'public.decide_from_message(uuid, text, public.main_item_kind, text, uuid)'::regprocedure),
  'decide_from_message は security definer で search_path を固定している'
);
-- 2
select ok(
  not has_function_privilege('anon', 'public.decide_from_message(uuid, text, public.main_item_kind, text, uuid)', 'execute'),
  'ログインしていない人（anon）は呼べない'
);
-- 3
select ok(
  not has_column_privilege('authenticated', 'public.main_items', 'replaces_item_id', 'insert')
  and not has_column_privilege('authenticated', 'public.main_items', 'replaces_item_id', 'update'),
  '画面からは「置き換えた前の項目」を直接入れられない・書き換えられない（変わった記録は RLS で読むだけ）'
);

-- ---------------------------------------------------------------
-- 権限
-- ---------------------------------------------------------------
select pg_temp.login('33333333-3333-3333-3333-333333333333');
-- 4
select throws_ok($$
  select public.decide_from_message('a1000000-0000-0000-0000-000000000001', '月額 1000 円')
$$, 'P0002', 'not_found', 'メンバーでない人は呼べない（発言があるかどうかも見せない）');

select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 5
select throws_ok($$
  select public.decide_from_message('a1000000-0000-0000-0000-000000000001', '月額 1000 円')
$$, '42501', 'not_owner', 'メンバーでも管理する人でなければ呼べない');

select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 6
select throws_ok($$
  select public.decide_from_message('a1000000-0000-0000-0000-0000000000ff', '無い発言')
$$, 'P0002', 'not_found', '無い発言は not_found');
-- 7
select throws_ok($$
  select public.decide_from_message('a1000000-0000-0000-0000-000000000001', '   ')
$$, '23514', 'title_required', '題名が空なら載せられない');
-- 8
select throws_ok($$
  select public.decide_from_message('a1000000-0000-0000-0000-000000000001', repeat('あ', 201))
$$, '22001', 'title_too_long', '題名は 200 文字まで');
-- 9
select throws_ok($$
  select public.decide_from_message('a1000000-0000-0000-0000-000000000001', '他人の項目を置き換え',
    p_replace_item_id => 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee')
$$, '23514', 'target_not_in_project', '別のプロジェクトの項目は置き換えられない');
-- 10
select throws_ok($$
  select public.decide_from_message('a1000000-0000-0000-0000-000000000001', '無い項目を置き換え',
    p_replace_item_id => 'b1000000-0000-0000-0000-0000000000ff')
$$, 'P0002', 'target_missing', '無い項目は置き換えられない');
-- 11
select is(
  (select count(*)::int from public.main_items where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  2, '断られたときは何も載らない');

-- ---------------------------------------------------------------
-- 新しく足す（既定の種類は決定）
-- ---------------------------------------------------------------
-- 12
select lives_ok($$
  select public.decide_from_message('a1000000-0000-0000-0000-000000000003', '  打ち合わせは毎週月曜  ',
    p_body => '全文：打ち合わせは毎週月曜にする')
$$, '管理する人は発言から決まったことにできる');
-- 13
select is(
  (select row(kind, title, body, status, source_branch_id, source_message_id, replaces_item_id)::text
   from public.main_items where source_message_id = 'a1000000-0000-0000-0000-000000000003'),
  row('decision'::public.main_item_kind, '打ち合わせは毎週月曜', '全文：打ち合わせは毎週月曜にする',
      'open'::public.main_item_status, 'c1000000-0000-0000-0000-000000000001'::uuid,
      'a1000000-0000-0000-0000-000000000003'::uuid, null::uuid)::text,
  '種類は決定・題名は前後の空白を落とす・話し合いと発言が出どころに入る');
-- 14
select is(
  (select row(h.op, h.merge_request_id, h.manual, h.changed_by, h.source_message_id, h.before is null)::text
   from public.main_history h
   join public.main_items mi on mi.id = h.main_item_id
   where mi.source_message_id = 'a1000000-0000-0000-0000-000000000003'),
  row('add'::public.merge_op, null::uuid, true, '11111111-1111-1111-1111-111111111111'::uuid,
      'a1000000-0000-0000-0000-000000000003'::uuid, true)::text,
  '変わった記録は 1 行だけ：足した・誰が・どの発言から（作ったときのトリガーと二重にならない）');
-- 15
select throws_ok($$
  select public.decide_from_message('a1000000-0000-0000-0000-000000000003', 'もう一度')
$$, '23505', 'already_decided', '同じ発言は 2 回載せられない');
-- 16
select is(
  (select count(*)::int from public.main_items where source_message_id = 'a1000000-0000-0000-0000-000000000003'),
  1, '2 回目は何も載らない');

-- ---------------------------------------------------------------
-- 前の項目を置き換える
-- ---------------------------------------------------------------
-- 17
select is(
  (public.decide_from_message('a1000000-0000-0000-0000-000000000001', '料金は月額 1000 円', 'decision', '',
     'b1000000-0000-0000-0000-000000000001') ->> 'replaced_item_id'),
  'b1000000-0000-0000-0000-000000000001', '前の項目を置き換えられる');
-- 18
select is(
  (select status::text from public.main_items where id = 'b1000000-0000-0000-0000-000000000001'),
  'superseded', '前の項目は「置き換え済み」になる');
-- 19
select is(
  (select title from public.main_items where replaces_item_id = 'b1000000-0000-0000-0000-000000000001'),
  '料金は月額 1000 円', '前の項目から「どれに置き換わったか」を引ける');
-- 20
select is(
  (select row(h.op, h.manual, h.changed_by, h.source_message_id, h.before ->> 'status', h.after ->> 'status')::text
   from public.main_history h where h.main_item_id = 'b1000000-0000-0000-0000-000000000001' and h.op = 'close'),
  row('close'::public.merge_op, true, '11111111-1111-1111-1111-111111111111'::uuid,
      'a1000000-0000-0000-0000-000000000001'::uuid, 'open', 'superseded')::text,
  '前の項目にも変わった記録（終えた・誰が・どの発言で）が残る');
-- 21
select is(
  (select h.after ->> 'replaces_item_id'
   from public.main_history h
   join public.main_items mi on mi.id = h.main_item_id
   where mi.replaces_item_id = 'b1000000-0000-0000-0000-000000000001' and h.op = 'add'),
  'b1000000-0000-0000-0000-000000000001', '新しい項目の記録から「置き換えた」ことが分かる');
-- 22
select throws_ok($$
  select public.decide_from_message('a1000000-0000-0000-0000-000000000002', '料金は月額 1200 円', 'decision', '',
    'b1000000-0000-0000-0000-000000000001')
$$, '55000', 'target_not_open', '置き換え済み（終わった）項目はもう置き換えられない');
-- 23
select lives_ok($$
  select public.decide_from_message('a1000000-0000-0000-0000-000000000004', '見積もりは来週出す', 'task')
$$, '種類を選べる（タスク）');
-- 24
select is(
  (select kind::text from public.main_items where source_message_id = 'a1000000-0000-0000-0000-000000000004'),
  'task', 'タスクとして載る');

-- member はメンバーなので記録を読める（RLS はそのまま）
select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 25
select is(
  (select count(*)::int from public.main_history where source_message_id is not null),
  4, 'メンバーは発言からの変わった記録を読める');
select pg_temp.login('33333333-3333-3333-3333-333333333333');
-- 26
select is(
  (select count(*)::int from public.main_history where source_message_id is not null),
  0, '部外者には見えない');

-- ---------------------------------------------------------------
-- 中身の変わらない「変える」
-- ---------------------------------------------------------------
select pg_temp.login('22222222-2222-2222-2222-222222222222');
insert into public.merge_requests (id, branch_id)
values ('f1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000002');
-- 27
select throws_ok($$
  insert into public.merge_request_items (merge_request_id, op, target_main_item_id)
  values ('f1000000-0000-0000-0000-000000000001', 'update', 'b1000000-0000-0000-0000-000000000002')
$$, '22023', 'update_no_change', '変える中身が 1 つも無い「変える」は入れられない');
-- 28
select throws_ok($$
  insert into public.merge_request_items (merge_request_id, op, target_main_item_id, title, body)
  values ('f1000000-0000-0000-0000-000000000001', 'update', 'b1000000-0000-0000-0000-000000000002', '  ', '')
$$, '22023', 'update_no_change', '空白だけの題名・本文も「中身なし」として断る');
-- 29
select lives_ok($$
  insert into public.merge_request_items (id, merge_request_id, op, target_main_item_id, title, body)
  values ('91000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'update',
          'b1000000-0000-0000-0000-000000000002', '見積もりを出す', 'もとの本文')
$$, '中身のある「変える」は入れられる（今と同じかどうかは反映のときに確かめる）');
-- 30
select throws_ok($$
  update public.merge_request_items set title = null, body = null
  where id = '91000000-0000-0000-0000-000000000001'
$$, '22023', 'update_no_change', '直して中身を空にすることもできない');
select public.open_merge_request('f1000000-0000-0000-0000-000000000001');

select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 31
select throws_ok($$ select public.merge_merge_request('f1000000-0000-0000-0000-000000000001') $$,
  '22023', 'update_no_change', '今の項目と同じ中身の「変える」は反映できない');
-- 32
select is(
  (select row(r.status, b.state)::text
   from public.merge_requests r
   join public.branches b on b.id = r.branch_id
   where r.id = 'f1000000-0000-0000-0000-000000000001'),
  row('open'::public.merge_request_status, 'merge_pending'::public.branch_state)::text,
  '断られたときは、反映のお願いも話し合いもそのまま');
-- 33
select is(
  (select count(*)::int from public.main_history where main_item_id = 'b1000000-0000-0000-0000-000000000002' and op = 'update'),
  0, '断られたときは変わった記録も増えない');

-- 中身が変わる「変える」は今までどおり反映できる
select public.reject_merge_request('f1000000-0000-0000-0000-000000000001');
select pg_temp.login('22222222-2222-2222-2222-222222222222');
insert into public.merge_requests (id, branch_id)
values ('f1000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000002');
insert into public.merge_request_items (merge_request_id, op, target_main_item_id, title, body)
values ('f1000000-0000-0000-0000-000000000002', 'update', 'b1000000-0000-0000-0000-000000000002',
        '見積もりを出す', '来週までに出す');
select public.open_merge_request('f1000000-0000-0000-0000-000000000002');
select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 34
select is((public.merge_merge_request('f1000000-0000-0000-0000-000000000002') ->> 'updated')::int,
  1, '本文だけでも変われば反映できる');
-- 35
select is((select body from public.main_items where id = 'b1000000-0000-0000-0000-000000000002'),
  '来週までに出す', '項目の本文が変わる');

-- ---------------------------------------------------------------
-- 発言が消えても項目と記録は残る（出どころだけ外れる）
-- ---------------------------------------------------------------
reset role;
delete from public.branches where id = 'c1000000-0000-0000-0000-000000000001';
-- 36
select is(
  (select count(*)::int from public.main_items
   where title in ('打ち合わせは毎週月曜', '料金は月額 1000 円') and source_message_id is null and source_branch_id is null),
  2, '話し合いを消しても、発言から載せた項目は残る');

select * from finish();
rollback;
