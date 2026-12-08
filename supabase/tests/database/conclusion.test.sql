-- 結論・直接の変更の記録・owner の付け替えの記録・却下したマージ依頼のテスト（pgTAP）。migration 20261128000015_conclusion
-- 4人：owner（プロジェクトを作る）、member（招待される）、early（member より先に入ったメンバー）、stranger（無関係）

begin;
create extension if not exists pgtap with schema extensions;

select plan(38);

insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('11111111-1111-1111-1111-111111111111', 'owner@test.local', '{}', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'member@test.local', '{}', 'authenticated', 'authenticated'),
  ('33333333-3333-3333-3333-333333333333', 'stranger@test.local', '{}', 'authenticated', 'authenticated'),
  ('44444444-4444-4444-4444-444444444444', 'early@test.local', '{}', 'authenticated', 'authenticated');

create or replace function pg_temp.login(p_user uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;

-- owner：プロジェクトを作り、2人を招待し、項目を作る
select pg_temp.login('11111111-1111-1111-1111-111111111111');
insert into public.projects (id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '結論のテスト');
select public.add_member_by_email('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'member@test.local');
select public.add_member_by_email('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'early@test.local');
insert into public.main_items (id, project_id, kind, title)
values
  ('d1000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'decision', '料金を決める'),
  ('d1000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'pending', '無料枠は保留'),
  ('d1000000-0000-0000-0000-000000000003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'task', '見積もりを出す'),
  -- マージ依頼から完了にする項目
  ('d2000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'decision', '名前を決める'),
  ('d2000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'pending', '色は保留'),
  ('d2000000-0000-0000-0000-000000000003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'task', '資料を作る');
insert into public.branches (id, project_id, title)
values
  ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'マージで完了にする'),
  ('c1000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '結論の無いものが紛れる'),
  ('c1000000-0000-0000-0000-000000000003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '候補から入れる'),
  ('c1000000-0000-0000-0000-000000000004', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '却下される');

-- 入った順をはっきりさせる（early が先、member が後）
reset role;
update public.project_members set created_at = now() - interval '2 days'
where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and user_id = '44444444-4444-4444-4444-444444444444';
update public.project_members set created_at = now() - interval '1 day'
where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and user_id = '22222222-2222-2222-2222-222222222222';

-- ---------------------------------------------------------------
-- 作りの確認
-- ---------------------------------------------------------------
-- 1
select ok(
  not has_table_privilege('authenticated', 'public.main_items', 'update'),
  'main_items は今までどおり画面から直接 UPDATE できない（変えるのは RPC だけ）'
);
-- 2
select ok(
  not has_column_privilege('authenticated', 'public.main_items', 'conclusion', 'insert'),
  'main_items に直接入れるときに結論は入れられない'
);
-- 3
select ok(
  has_column_privilege('authenticated', 'public.merge_request_items', 'conclusion', 'update'),
  'マージ依頼の項目の結論は（下書きのあいだ）直せる'
);
-- 4
select ok(
  (select p.prosecdef and p.proconfig @> array['search_path=""']
   from pg_proc p
   where p.oid = 'public.quick_update_main_item(uuid, public.main_item_status, uuid, boolean, date, boolean, text)'::regprocedure)
  and not exists (select 1 from pg_proc p where p.proname = 'quick_update_main_item' and p.pronargs = 6),
  'quick_update_main_item は結論の引数つきの 1 つだけ（security definer・search_path 固定）'
);

-- ---------------------------------------------------------------
-- 直接の完了（member が押す）
-- ---------------------------------------------------------------
select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 5
select throws_ok($$
  select public.quick_update_main_item('d1000000-0000-0000-0000-000000000001', p_status => 'done')
$$, '23514', 'conclusion_required', '決定を結論なしで完了にできない');
-- 6
select throws_ok($$
  select public.quick_update_main_item('d1000000-0000-0000-0000-000000000002', p_status => 'done', p_conclusion => '   ')
$$, '23514', 'conclusion_required', '保留も、空白だけの結論では完了にできない');
-- 7
select is(
  public.quick_update_main_item('d1000000-0000-0000-0000-000000000001', p_status => 'done',
    p_conclusion => '  月額 1000 円にする  ') -> 'changed',
  '["status", "conclusion"]'::jsonb,
  '決定は結論つきなら完了にでき、変えた列に status と conclusion が返る'
);
-- 8
select is(
  (select row(status, conclusion)::text from public.main_items where id = 'd1000000-0000-0000-0000-000000000001'),
  row('done'::public.main_item_status, '月額 1000 円にする')::text,
  '状態が完了になり、結論は前後の空白を除いて入る'
);
-- 9
select is(
  (select row(op, merge_request_id, manual, changed_by, before ->> 'conclusion', after ->> 'conclusion',
              after ->> 'status')::text
   from public.main_history
   where main_item_id = 'd1000000-0000-0000-0000-000000000001' and op = 'update'),
  row('update'::public.merge_op, null::uuid, true, '22222222-2222-2222-2222-222222222222'::uuid,
      null::text, '月額 1000 円にする', 'done')::text,
  '直接の完了は「直接の変更」（マージ依頼なし・押した人つき）として残り、履歴の after に結論が入る'
);
-- 10
select is(
  public.quick_update_main_item('d1000000-0000-0000-0000-000000000003', p_status => 'done') -> 'changed',
  '["status"]'::jsonb,
  'タスクは結論なしでも完了にできる'
);
-- 11
select is(
  (select conclusion from public.main_items where id = 'd1000000-0000-0000-0000-000000000003'),
  null::text,
  'タスクを結論なしで完了にすると、結論は空のまま'
);
-- 12
select throws_ok($$
  select public.quick_update_main_item('d1000000-0000-0000-0000-000000000002', p_conclusion => '結論だけ')
$$, '22023', 'conclusion_needs_done', '完了でない項目に結論だけは入れられない');
-- 13
select is(
  public.quick_update_main_item('d1000000-0000-0000-0000-000000000001', p_conclusion => '月額 1200 円にする') -> 'changed',
  '["conclusion"]'::jsonb,
  '完了の決定は、結論だけを直せる'
);
-- 14
select throws_ok($$
  select public.quick_update_main_item('d1000000-0000-0000-0000-000000000001', p_conclusion => '')
$$, '23514', 'conclusion_required', '完了の決定の結論は空にできない');
-- 15
select is(
  public.quick_update_main_item('d1000000-0000-0000-0000-000000000001', p_status => 'open') -> 'changed',
  '["status", "conclusion"]'::jsonb,
  '未完了に戻すと、結論も空になる'
);
-- 16
select is(
  (select before ->> 'conclusion' from public.main_history
   where main_item_id = 'd1000000-0000-0000-0000-000000000001' and op = 'update'
     and after ->> 'status' = 'open'),
  '月額 1200 円にする',
  '戻す前の結論は履歴の before に残る'
);
-- 17
select throws_ok($$
  update public.main_items set conclusion = 'こっそり' where id = 'd1000000-0000-0000-0000-000000000002'
$$, '42501', null, '結論を main_items に直接書き込めない');

-- ---------------------------------------------------------------
-- マージ依頼の close（member が作る、owner がマージする）
-- ---------------------------------------------------------------
insert into public.merge_requests (id, branch_id)
values ('f1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001');
-- 18
select throws_ok($$
  insert into public.merge_request_items (merge_request_id, op, target_main_item_id)
  values ('f1000000-0000-0000-0000-000000000001', 'close', 'd2000000-0000-0000-0000-000000000001')
$$, '23514', 'conclusion_required', '決定を完了にする項目は、結論なしでは足せない');
-- 19
select lives_ok($$
  insert into public.merge_request_items (id, merge_request_id, op, target_main_item_id, conclusion)
  values
    ('91000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'close',
     'd2000000-0000-0000-0000-000000000001', '  branchchat にする  '),
    ('91000000-0000-0000-0000-000000000002', 'f1000000-0000-0000-0000-000000000001', 'close',
     'd2000000-0000-0000-0000-000000000002', '青にする');
  insert into public.merge_request_items (id, merge_request_id, op, target_main_item_id)
  values ('91000000-0000-0000-0000-000000000003', 'f1000000-0000-0000-0000-000000000001', 'close',
          'd2000000-0000-0000-0000-000000000003')
$$, '決定・保留は結論つきで、タスクは結論なしで、完了にする項目を足せる');
-- 20
select throws_ok($$
  update public.merge_request_items set conclusion = ' ' where id = '91000000-0000-0000-0000-000000000002'
$$, '23514', 'conclusion_required', '項目を直すときも、決定・保留の結論は空にできない');
-- 21
select is(
  (select conclusion from public.merge_request_items where id = '91000000-0000-0000-0000-000000000001'),
  'branchchat にする',
  '項目の結論は前後の空白を除いて残る'
);
-- 22
select is(
  (select count(*)::int from public.merge_request_items
   where merge_request_id = 'f1000000-0000-0000-0000-000000000001' and conclusion is null and op = 'close'),
  1,
  '結論が空なのはタスクの項目だけ'
);

select public.open_merge_request('f1000000-0000-0000-0000-000000000001');
select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 23
select lives_ok($$ select public.merge_merge_request('f1000000-0000-0000-0000-000000000001') $$,
  'owner は結論つきのマージ依頼をマージできる');
-- 24
select is(
  (select array_agg(row(id, status, conclusion)::text order by id) from public.main_items
   where id in ('d2000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000002',
                'd2000000-0000-0000-0000-000000000003')),
  array[
    row('d2000000-0000-0000-0000-000000000001'::uuid, 'done'::public.main_item_status, 'branchchat にする')::text,
    row('d2000000-0000-0000-0000-000000000002'::uuid, 'done'::public.main_item_status, '青にする')::text,
    row('d2000000-0000-0000-0000-000000000003'::uuid, 'done'::public.main_item_status, null::text)::text
  ],
  'マージで 3 つとも完了になり、結論が main 項目に入る'
);
-- 25
select is(
  (select row(manual, merge_request_id, before ->> 'conclusion', after ->> 'conclusion')::text
   from public.main_history
   where main_item_id = 'd2000000-0000-0000-0000-000000000002' and op = 'close'),
  row(false, 'f1000000-0000-0000-0000-000000000001'::uuid, null::text, '青にする')::text,
  'マージの履歴の after に結論が入る（マージ依頼から・手での変更ではない）'
);

-- マージのときの確かめ：トリガーを外して結論の無い項目を紛れ込ませる
reset role;
insert into public.main_items (id, project_id, kind, title)
values ('d3000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'decision', '紛れ込む決定');
insert into public.merge_requests (id, branch_id, created_by)
values ('f1000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000002',
        '22222222-2222-2222-2222-222222222222');
alter table public.merge_request_items disable trigger merge_request_items_conclusion;
insert into public.merge_request_items (merge_request_id, op, target_main_item_id)
values ('f1000000-0000-0000-0000-000000000002', 'close', 'd3000000-0000-0000-0000-000000000001');
alter table public.merge_request_items enable trigger merge_request_items_conclusion;
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select public.open_merge_request('f1000000-0000-0000-0000-000000000002');
select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 26
select throws_ok($$ select public.merge_merge_request('f1000000-0000-0000-0000-000000000002') $$,
  '23514', 'conclusion_required', 'マージのときも、結論の無い決定の完了は弾く');
-- 27
select is(
  (select status::text from public.main_items where id = 'd3000000-0000-0000-0000-000000000001'),
  'open',
  '弾いたときは何も反映されない'
);

-- ---------------------------------------------------------------
-- 候補を下書きへ入れる（add_candidates_to_draft）
-- ---------------------------------------------------------------
select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 28
select is(
  (public.add_candidates_to_draft('c1000000-0000-0000-0000-000000000003', jsonb_build_array(
     jsonb_build_object('op', 'close', 'target_main_item_id', 'd1000000-0000-0000-0000-000000000001'),
     jsonb_build_object('op', 'close', 'target_main_item_id', 'd1000000-0000-0000-0000-000000000002',
       'body', ' 無料枠は 5 つにする ')
   )) - 'merge_request_id'),
  '{"status": "draft", "added": 1, "skipped": 1, "duplicates": 0}'::jsonb,
  '本文（= 結論）の無い決定の完了の候補は外し、本文のある保留の候補は入れる'
);
-- 29
select is(
  (select row(i.target_main_item_id, i.conclusion, i.body)::text
   from public.merge_request_items i join public.merge_requests r on r.id = i.merge_request_id
   where r.branch_id = 'c1000000-0000-0000-0000-000000000003'),
  row('d1000000-0000-0000-0000-000000000002'::uuid, '無料枠は 5 つにする', null::text)::text,
  '完了の候補の本文は結論として入る'
);

-- ---------------------------------------------------------------
-- 却下したマージ依頼：却下した人・日時が残り、中身はあとから読める。main には残らない
-- ---------------------------------------------------------------
insert into public.merge_requests (id, branch_id)
values ('f1000000-0000-0000-0000-000000000004', 'c1000000-0000-0000-0000-000000000004');
insert into public.merge_request_items (merge_request_id, op, kind, title)
values ('f1000000-0000-0000-0000-000000000004', 'add', 'decision', '却下される案');
select public.open_merge_request('f1000000-0000-0000-0000-000000000004');
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select public.reject_merge_request('f1000000-0000-0000-0000-000000000004');
select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 30
select is(
  (select row(status, rejected_by, rejected_at is not null)::text
   from public.merge_requests where id = 'f1000000-0000-0000-0000-000000000004'),
  row('rejected'::public.merge_request_status, '11111111-1111-1111-1111-111111111111'::uuid, true)::text,
  '却下すると、却下した人と日時が残る'
);
-- 31
select is(
  (select title from public.merge_request_items where merge_request_id = 'f1000000-0000-0000-0000-000000000004'),
  '却下される案',
  '却下したマージ依頼の項目は、メンバーがあとから読める'
);
-- 32
select is(
  (select count(*)::int from public.main_items where title = '却下される案'),
  0,
  '却下した案は main には残らない'
);
-- 33
select throws_ok($$
  insert into public.merge_requests (branch_id, rejected_by)
  values ('c1000000-0000-0000-0000-000000000004', '22222222-2222-2222-2222-222222222222')
$$, '42501', null, '却下した人を画面から書き込めない');

-- ---------------------------------------------------------------
-- owner の付け替えの記録（project_events）
-- ---------------------------------------------------------------
-- 34
select throws_ok($$
  insert into public.project_events (project_id, kind, user_id)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'owner_promoted', '22222222-2222-2222-2222-222222222222')
$$, '42501', null, 'プロジェクトの出来事は画面から書き込めない');

-- stranger：メンバーがひとりだけ（自分が owner）のプロジェクト
select pg_temp.login('33333333-3333-3333-3333-333333333333');
insert into public.projects (id, name) values ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'ひとりのプロジェクト');

reset role;
delete from auth.users where id = '11111111-1111-1111-1111-111111111111';
delete from auth.users where id = '33333333-3333-3333-3333-333333333333';

select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 35
select is(
  (select row(kind, user_id, detail)::text from public.project_events
   where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  row('owner_promoted', '44444444-4444-4444-4444-444444444444'::uuid, '{"reason": "owner_left"}'::jsonb)::text,
  'owner が退会すると、いちばん古いメンバー（early）が owner になったことが記録され、メンバーが読める'
);
-- 36
select is(
  (select role::text from public.project_members
   where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and user_id = '44444444-4444-4444-4444-444444444444'),
  'owner',
  'early が owner になっている'
);

reset role;
-- 37
select is(
  (select row((select count(*) from public.projects where id = 'dddddddd-dddd-dddd-dddd-dddddddddddd'),
              (select count(*) from public.project_events where project_id = 'dddddddd-dddd-dddd-dddd-dddddddddddd'))::text),
  row(1::bigint, 0::bigint)::text,
  'メンバーがいなければ何も記録せず、プロジェクトは残す'
);

-- 38
insert into auth.users (id, email, raw_user_meta_data, aud, role)
values ('55555555-5555-5555-5555-555555555555', 'outsider@test.local', '{}', 'authenticated', 'authenticated');
select pg_temp.login('55555555-5555-5555-5555-555555555555');
select is(
  (select count(*)::int from public.project_events),
  0,
  'メンバーでない人には、プロジェクトの出来事は見えない'
);

select * from finish();
rollback;
