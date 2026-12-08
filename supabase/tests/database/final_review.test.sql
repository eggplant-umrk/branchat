-- 最後のレビューの指摘への対応（migration 0013）のテスト（pgTAP）
-- 3人：owner（プロジェクトを作る）、member（招待される）、stranger（無関係）

begin;
create extension if not exists pgtap with schema extensions;

select plan(33);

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
insert into public.projects (id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '最後のレビュー');
select public.add_member_by_email('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'member@test.local');
insert into public.main_items (id, project_id, kind, title)
values ('b1b1b1b1-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'task', '見積もりを出す');

-- ---------------------------------------------------------------
-- 指摘1：main_items は直接 UPDATE できない。変更は RPC だけ
-- ---------------------------------------------------------------
-- 1
select throws_ok($$
  update public.main_items set title = '書き換え' where id = 'b1b1b1b1-0000-0000-0000-000000000001'
$$, '42501', null, 'owner でも main 項目の中身を直接は変えられない');
-- 2
select throws_ok($$
  update public.main_items set ball_holder_id = '22222222-2222-2222-2222-222222222222'
  where id = 'b1b1b1b1-0000-0000-0000-000000000001'
$$, '42501', null, 'ボールを持つ人も直接は変えられない（quick_update_main_item を使う）');
-- 3
select throws_ok($$
  update public.main_items set status = 'done' where id = 'b1b1b1b1-0000-0000-0000-000000000001'
$$, '42501', null, '状態も直接は変えられない');
-- 4
select is(
  (public.quick_update_main_item('b1b1b1b1-0000-0000-0000-000000000001',
     p_ball_holder_id => '22222222-2222-2222-2222-222222222222') -> 'changed'),
  '["ball_holder_id"]'::jsonb,
  'quick_update_main_item ではボールを渡せる'
);
-- 5
select ok(
  not has_column_privilege('authenticated', 'public.main_items', 'ball_holder_id', 'UPDATE')
  and not has_column_privilege('authenticated', 'public.main_items', 'title', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.main_items', 'UPDATE'),
  'authenticated には main_items の UPDATE 権限が列にも表にも無い'
);

-- ---------------------------------------------------------------
-- 指摘2：直接の insert は列を絞る。担当・ボールはメンバーだけ。作ったら履歴が残る
-- ---------------------------------------------------------------
-- 6
select throws_ok($$
  insert into public.main_items (project_id, kind, title, status)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'task', 'はじめから完了', 'done')
$$, '42501', null, '状態（status）は入れられない');
-- 7
select throws_ok($$
  insert into public.main_items (project_id, kind, title, source_branch_id)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'task', '出どころの偽装', null)
$$, '42501', null, '出どころ（source_*）は入れられない');
-- 8
select throws_ok($$
  insert into public.main_items (project_id, kind, title, assignee_id)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'task', '部外者に振る', '33333333-3333-3333-3333-333333333333')
$$, '23514', 'person_not_member', 'メンバーでない人を担当にできない');
-- 9
select throws_ok($$
  insert into public.main_items (project_id, kind, title, ball_holder_id)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'task', '部外者に渡す', '33333333-3333-3333-3333-333333333333')
$$, '23514', 'person_not_member', 'メンバーでない人にボールを持たせられない');
-- 10
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select lives_ok($$
  insert into public.main_items (id, project_id, kind, title, body, assignee_id, due_date, ball_holder_id, next_review_date)
  values ('b1b1b1b1-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'pending', '画面から足す', '本文',
          '11111111-1111-1111-1111-111111111111', '2026-12-01', '22222222-2222-2222-2222-222222222222', '2026-12-05')
$$, '画面が送る列（メンバーの担当・ボール付き）なら入れられる');
-- 11
select is(
  (select row(op, merge_request_id, manual, changed_by, before is null, after ->> 'title')::text
   from public.main_history where main_item_id = 'b1b1b1b1-0000-0000-0000-000000000002'),
  row('add'::public.merge_op, null::uuid, true, '22222222-2222-2222-2222-222222222222'::uuid, true, '画面から足す')::text,
  '手で足すと、履歴に add・手での変更・足した人が残る'
);
-- 12
select is(
  (select count(*)::int from public.main_history
   where main_item_id = 'b1b1b1b1-0000-0000-0000-000000000001' and op = 'add' and manual),
  1, '準備で owner が足した項目にも、作ったときの履歴が 1 件ある'
);

-- マージの RPC から足した項目は、履歴が 1 件だけ（RPC の書く manual = false の 1 件）
insert into public.branches (id, project_id, title)
values ('c1c1c1c1-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '料金の相談');
insert into public.merge_requests (id, branch_id)
values ('f1f1f1f1-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001');
insert into public.merge_request_items (merge_request_id, op, kind, title)
values ('f1f1f1f1-0000-0000-0000-000000000001', 'add', 'decision', 'マージで足す');
select public.open_merge_request('f1f1f1f1-0000-0000-0000-000000000001');
select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 13
select is(
  (public.merge_merge_request('f1f1f1f1-0000-0000-0000-000000000001') ->> 'added'),
  '1', 'マージで項目を足せる'
);
-- 14
select is(
  (select string_agg(row(h.manual, h.merge_request_id is not null)::text, ',')
   from public.main_history h join public.main_items i on i.id = h.main_item_id
   where i.title = 'マージで足す'),
  '(f,t)', 'マージで足した項目の履歴は 1 件だけ（二重にならない）'
);
-- 15
select is(
  (select row(status, source_branch_id)::text from public.main_items where title = 'マージで足す'),
  row('open'::public.main_item_status, 'c1c1c1c1-0000-0000-0000-000000000001'::uuid)::text,
  'マージの RPC は status・出どころを入れられる'
);
-- 16
select is(
  current_setting('branchchat.merge_insert', true),
  '',
  'マージの RPC が終わったら、履歴を書かない印は外れている'
);

-- ---------------------------------------------------------------
-- 指摘3：messages・branches の直接の insert は列を絞る
-- ---------------------------------------------------------------
-- 17
select lives_ok($$
  insert into public.messages (branch_id, body) values ('c1c1c1c1-0000-0000-0000-000000000001', '画面からの発言')
$$, '画面が送る列（branch_id・body）ならメッセージを書ける');
-- 18
select is(
  (select user_id from public.messages where body = '画面からの発言'),
  '11111111-1111-1111-1111-111111111111'::uuid,
  'メッセージの書いた人は既定値（ログインしている人）になる'
);
-- 19
select throws_ok($$
  insert into public.messages (branch_id, body, created_at)
  values ('c1c1c1c1-0000-0000-0000-000000000001', '昔の発言', '2020-01-01')
$$, '42501', null, 'メッセージの created_at は入れられない');
-- 20
select throws_ok($$
  insert into public.messages (branch_id, user_id, body)
  values ('c1c1c1c1-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', '本人でも user_id は送れない')
$$, '42501', null, 'メッセージの user_id は入れられない');
-- 21
select lives_ok($$
  insert into public.branches (id, project_id, title, parent_main_item_id, created_by)
  values ('c1c1c1c1-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '画面から切る',
          'b1b1b1b1-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111')
$$, '画面が送る列（project_id・title・parent_main_item_id・created_by）ならブランチを作れる');
-- 22
select is(
  (select row(origin, state, last_message_at is null)::text from public.branches
   where id = 'c1c1c1c1-0000-0000-0000-000000000002'),
  row('chat'::public.branch_origin, 'discussing'::public.branch_state, true)::text,
  '作ったブランチは chat・discussing・発言なし'
);
-- 23
select throws_ok($$
  insert into public.branches (project_id, title, origin)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '議事録のふり', 'meeting')
$$, '42501', null, 'ブランチの origin は入れられない');
-- 24
select throws_ok($$
  insert into public.branches (project_id, title, last_message_at, created_at)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '新しく見せる', '2099-01-01', '2099-01-01')
$$, '42501', null, 'ブランチの created_at・last_message_at は入れられない');
-- 25
select throws_ok($$
  insert into public.branches (project_id, title, state)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '放置のふり', 'stale')
$$, '42501', null, 'ブランチの state は入れられない');

-- 議事録の取り込み（security definer の RPC）は今までどおり、origin・created_at を入れられる
select public.import_meeting('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '定例の議事録', null,
  array['1 つめ', '2 つめ', '3 つめ']);
-- 26
select is(
  (select row(b.origin, b.created_by, count(m.id))::text
   from public.branches b join public.messages m on m.branch_id = b.id
   where b.title = '定例の議事録'
   group by b.origin, b.created_by),
  row('meeting'::public.branch_origin, '11111111-1111-1111-1111-111111111111'::uuid, 3::bigint)::text,
  'import_meeting は列を絞ったあとも、議事録のブランチとメッセージを作れる'
);
-- 27
select is(
  (select string_agg(m.body, ',' order by m.created_at)
   from public.messages m join public.branches b on b.id = m.branch_id
   where b.title = '定例の議事録'),
  '1 つめ,2 つめ,3 つめ',
  'import_meeting はメッセージの created_at をずらして順番どおりに並べられる'
);

-- ---------------------------------------------------------------
-- 指摘6：updated_at は中身の列が変わったときだけ進む
-- 同じトランザクションの中では now() が変わらないので、先に updated_at を昔にしておく
-- ---------------------------------------------------------------
reset role;
update public.main_items set updated_at = '2020-01-01 00:00:00+00'
where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
-- 28
select is(
  (select count(*)::int from public.main_items
   where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and updated_at = '2020-01-01 00:00:00+00'),
  (select count(*)::int from public.main_items where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  '中身の列が変わらない更新では、updated_at は進まない（渡した値のまま）'
);

-- member（b1..0001 のボール、b1..0002 のボールを持っている）が退会する
delete from auth.users where id = '22222222-2222-2222-2222-222222222222';
-- 29
select is(
  (select row(ball_holder_id is null, updated_at = '2020-01-01 00:00:00+00')::text
   from public.main_items where id = 'b1b1b1b1-0000-0000-0000-000000000001'),
  row(true, true)::text,
  'ボールを持つ人が退会して null になっても、updated_at は進まない'
);
-- 30
select is(
  (select row(ball_holder_id is null, updated_at = '2020-01-01 00:00:00+00')::text
   from public.main_items where id = 'b1b1b1b1-0000-0000-0000-000000000002'),
  row(true, true)::text,
  '画面から足した項目も、退会で「更新」にならない'
);

select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 31
select is(
  (public.quick_update_main_item('b1b1b1b1-0000-0000-0000-000000000001',
     p_ball_holder_id => '11111111-1111-1111-1111-111111111111') -> 'changed'),
  '["ball_holder_id"]'::jsonb,
  'ボールを自分に渡す'
);
-- 32
select ok(
  (select updated_at > '2020-01-01 00:00:00+00' from public.main_items where id = 'b1b1b1b1-0000-0000-0000-000000000001'),
  '人の手でボールを変えると updated_at が進む'
);
-- 33
select public.quick_update_main_item('b1b1b1b1-0000-0000-0000-000000000002', p_clear_next_review_date => true);
select ok(
  (select updated_at > '2020-01-01 00:00:00+00' from public.main_items where id = 'b1b1b1b1-0000-0000-0000-000000000002'),
  '見直し日を空にしても updated_at が進む'
);

select * from finish();
rollback;
