-- その場でさばく（quick_update_main_item）のテスト（pgTAP）
-- 3人：owner（プロジェクトを作る）、member（招待される）、stranger（無関係）

begin;
create extension if not exists pgtap with schema extensions;

select plan(26);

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
insert into public.projects (id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'さばくテスト');
select public.add_member_by_email('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'member@test.local');
insert into public.main_items (id, project_id, kind, title, body, ball_holder_id, next_review_date)
values
  ('d1d1d1d1-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'pending',
   '料金を決める', '会議で保留', '11111111-1111-1111-1111-111111111111', '2026-11-28'),
  ('d1d1d1d1-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'task',
   '見積もりを出す', '', null, null);

-- ---------------------------------------------------------------
-- 作りの確認
-- ---------------------------------------------------------------
reset role;
-- 1
select ok(
  (select p.prosecdef and p.proconfig @> array['search_path=""']
   from pg_proc p
   where p.oid = 'public.quick_update_main_item(uuid, public.main_item_status, uuid, boolean, date, boolean, text)'::regprocedure),
  'quick_update_main_item は security definer で search_path を固定している'
);
-- 2
select ok(
  not has_function_privilege('anon',
    'public.quick_update_main_item(uuid, public.main_item_status, uuid, boolean, date, boolean, text)', 'execute'),
  'ログインしていない人（anon）は呼べない'
);

-- ---------------------------------------------------------------
-- 権限
-- ---------------------------------------------------------------
-- 3
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select throws_ok($$
  select public.quick_update_main_item('d1d1d1d1-0000-0000-0000-000000000001', p_status => 'done')
$$, 'P0002', 'not_found', 'メンバーでない人は変えられない（項目があるかどうかも見せない）');
-- 4
select throws_ok($$
  select public.quick_update_main_item('d1d1d1d1-0000-0000-0000-0000000000ff', p_status => 'done')
$$, 'P0002', 'not_found', '無い項目は not_found');

-- 5
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select throws_ok($$
  select public.quick_update_main_item('d1d1d1d1-0000-0000-0000-000000000001',
    p_ball_holder_id => '33333333-3333-3333-3333-333333333333')
$$, '23514', 'person_not_member', 'ボールはメンバーでない人には渡せない');
-- 6
select throws_ok($$
  select public.quick_update_main_item('d1d1d1d1-0000-0000-0000-000000000001',
    p_ball_holder_id => '22222222-2222-2222-2222-222222222222', p_clear_ball_holder => true)
$$, '22023', 'conflicting_args', '渡すと空にするを同時には頼めない');
-- 7
select throws_ok($$
  select public.quick_update_main_item('d1d1d1d1-0000-0000-0000-000000000001',
    p_next_review_date => '2026-12-01', p_clear_next_review_date => true)
$$, '22023', 'conflicting_args', '見直し日の指定と空にするを同時には頼めない');

-- ---------------------------------------------------------------
-- ボールを渡す（member が呼ぶ。メンバーなら owner でなくてよい）
-- ---------------------------------------------------------------
-- 8
select is(
  public.quick_update_main_item('d1d1d1d1-0000-0000-0000-000000000001',
    p_ball_holder_id => '22222222-2222-2222-2222-222222222222') -> 'changed',
  '["ball_holder_id"]'::jsonb,
  'ボールを渡すと、変えた列として ball_holder_id が返る'
);
-- 9
select is(
  (select ball_holder_id from public.main_items where id = 'd1d1d1d1-0000-0000-0000-000000000001'),
  '22222222-2222-2222-2222-222222222222'::uuid,
  'ボールを持つ人が変わった'
);
-- 10
select is(
  (select row(status, next_review_date, title, body, kind)::text from public.main_items
   where id = 'd1d1d1d1-0000-0000-0000-000000000001'),
  row('open'::public.main_item_status, '2026-11-28'::date, '料金を決める', '会議で保留',
      'pending'::public.main_item_kind)::text,
  'ほかの列（状態・見直し日・タイトル・本文・種類）は変わらない'
);
-- 11
select is(
  (select row(op, merge_request_id, manual, changed_by)::text from public.main_history
   where main_item_id = 'd1d1d1d1-0000-0000-0000-000000000001' and op = 'update'),
  row('update'::public.merge_op, null::uuid, true, '22222222-2222-2222-2222-222222222222'::uuid)::text,
  '履歴が 1 件：op は update、マージ依頼は null、手での変更、変えた人つき'
);
-- 12
select is(
  (select row(before ->> 'ball_holder_id', after ->> 'ball_holder_id')::text from public.main_history
   where main_item_id = 'd1d1d1d1-0000-0000-0000-000000000001' and op = 'update'),
  row('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222')::text,
  '履歴の before / after に、変える前と後の値が残る'
);

-- ---------------------------------------------------------------
-- 見直し日を延ばす・空にする
-- ---------------------------------------------------------------
-- 13
select is(
  public.quick_update_main_item('d1d1d1d1-0000-0000-0000-000000000001',
    p_next_review_date => '2026-12-05') -> 'changed',
  '["next_review_date"]'::jsonb,
  '見直し日を延ばせる'
);
-- 14
select is(
  (select next_review_date from public.main_items where id = 'd1d1d1d1-0000-0000-0000-000000000001'),
  '2026-12-05'::date,
  '見直し日が変わった'
);
-- 15
select is(
  (select ball_holder_id from public.main_items where id = 'd1d1d1d1-0000-0000-0000-000000000001'),
  '22222222-2222-2222-2222-222222222222'::uuid,
  '見直し日だけを変えても、ボールを持つ人は変わらない'
);
-- 16
select is(
  public.quick_update_main_item('d1d1d1d1-0000-0000-0000-000000000001',
    p_clear_next_review_date => true, p_clear_ball_holder => true) -> 'changed',
  '["ball_holder_id", "next_review_date"]'::jsonb,
  'ボールを持つ人と見直し日を空にできる'
);
-- 17
select is(
  (select row(ball_holder_id, next_review_date)::text from public.main_items
   where id = 'd1d1d1d1-0000-0000-0000-000000000001'),
  row(null::uuid, null::date)::text,
  '空になった'
);

-- ---------------------------------------------------------------
-- 何も変わらないとき
-- ---------------------------------------------------------------
-- 18
select is(
  public.quick_update_main_item('d1d1d1d1-0000-0000-0000-000000000001', p_status => 'open') -> 'changed',
  '[]'::jsonb,
  '今と同じ値なら、変えた列は空'
);
-- 19
select is(
  (select count(*)::int from public.main_history where main_item_id = 'd1d1d1d1-0000-0000-0000-000000000001' and op = 'update'),
  3,
  '何も変わらないときは履歴を残さない（ここまでの 3 件のまま）'
);

-- ---------------------------------------------------------------
-- 完了にする（owner が呼ぶ）
-- ---------------------------------------------------------------
select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 20
select is(
  public.quick_update_main_item('d1d1d1d1-0000-0000-0000-000000000002', p_status => 'done') -> 'changed',
  '["status"]'::jsonb,
  'タスクを完了にできる'
);
-- 21
select is(
  (select status from public.main_items where id = 'd1d1d1d1-0000-0000-0000-000000000002'),
  'done'::public.main_item_status,
  '状態が完了になった'
);
-- 22
select is(
  (select row(before ->> 'status', after ->> 'status', changed_by)::text from public.main_history
   where main_item_id = 'd1d1d1d1-0000-0000-0000-000000000002' and op = 'update'),
  row('open', 'done', '11111111-1111-1111-1111-111111111111'::uuid)::text,
  '完了にした履歴が残る'
);

-- ---------------------------------------------------------------
-- 履歴は画面から書けない。マージ依頼からの履歴は manual = false
-- （migration 0013 から、項目を作ったときの履歴 op = add も残るので、ここでは op = update だけを数える）
-- ---------------------------------------------------------------
-- 23
select throws_ok($$
  insert into public.main_history (project_id, main_item_id, op, manual, changed_by)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'd1d1d1d1-0000-0000-0000-000000000002', 'update', true,
          '11111111-1111-1111-1111-111111111111')
$$, '42501', null, '履歴を画面から直接は書けない');
-- 24
select is(
  (select count(*)::int from public.main_history where manual and changed_by is not null and op = 'update'),
  4,
  '手での変更の履歴は 4 件'
);
reset role;
insert into public.main_history (project_id, main_item_id, op, before, after)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'd1d1d1d1-0000-0000-0000-000000000002', 'update', '{}', '{}');
-- 25
select is(
  (select count(*)::int from public.main_history
    where not manual and changed_by is null and main_item_id = 'd1d1d1d1-0000-0000-0000-000000000002'),  -- このテストの項目だけを見る
  1,
  '列を指定しない履歴（マージ依頼からの書き方）は manual = false・changed_by = null になる'
);

-- 26
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select is(
  (select count(*)::int from public.main_history),
  0,
  'メンバーでない人には履歴が見えない'
);

select * from finish();
rollback;
