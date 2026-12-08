-- 第4周のレビューの指摘への対応（migration 0014）のテスト（pgTAP）
-- 議事録の候補を下書きへ入れる RPC（add_candidates_to_draft）
-- 3人：owner（プロジェクトを作る）、member（招待される）、stranger（無関係。別のプロジェクトを持つ）

begin;
create extension if not exists pgtap with schema extensions;

select plan(22);

insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('11111111-1111-1111-1111-111111111111', 'owner@test.local', '{}', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'member@test.local', '{}', 'authenticated', 'authenticated'),
  ('33333333-3333-3333-3333-333333333333', 'stranger@test.local', '{}', 'authenticated', 'authenticated');

create or replace function pg_temp.login(p_user uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;

-- stranger のプロジェクトと項目（別プロジェクトの対象として使う）
select pg_temp.login('33333333-3333-3333-3333-333333333333');
insert into public.projects (id, name) values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'よそのプロジェクト');
insert into public.main_items (id, project_id, kind, title)
values ('b9b9b9b9-0000-0000-0000-000000000099', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'task', 'よその項目');

select pg_temp.login('11111111-1111-1111-1111-111111111111');
insert into public.projects (id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '議事録の下書き');
select public.add_member_by_email('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'member@test.local');
insert into public.main_items (id, project_id, kind, title)
values ('b1b1b1b1-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'task', '見積もりを出す');
-- 議事録のブランチ（発言 2 つ）と、別のブランチ（発言 1 つ）
select public.import_meeting('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '定例', null, array['料金は月 1000 円', '見積もりは済んだ']);
insert into public.branches (id, project_id, title)
values ('c2c2c2c2-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '別の相談');
insert into public.messages (id, branch_id, body)
values ('d2d2d2d2-0000-0000-0000-000000000002', 'c2c2c2c2-0000-0000-0000-000000000002', '別のブランチの発言');

create temp table t (k text primary key, v text);
grant all on t to authenticated;
insert into t select 'branch', id::text from public.branches where title = '定例';
insert into t select 'msg', m.id::text from public.messages m join public.branches b on b.id = m.branch_id
  where b.title = '定例' and m.body = '料金は月 1000 円';

create or replace function pg_temp.v(p_k text) returns uuid language sql as $$
  select v::uuid from t where k = p_k;
$$;

-- ---------------------------------------------------------------
-- 権限
-- ---------------------------------------------------------------
-- 1
select ok(
  has_function_privilege('authenticated', 'public.add_candidates_to_draft(uuid, jsonb)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.add_candidates_to_draft(uuid, jsonb)', 'EXECUTE'),
  'authenticated は呼べて、anon は呼べない'
);
-- 2
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select throws_ok(
  format($$ select public.add_candidates_to_draft(%L, '[{"op":"add","kind":"task","title":"部外者"}]') $$, pg_temp.v('branch')),
  'P0002', 'not_found', 'メンバーでない人は入れられない（見つからない扱い）'
);
-- 3
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select throws_ok(
  format($$ select public.add_candidates_to_draft(%L, '{"op":"add"}') $$, pg_temp.v('branch')),
  '22023', 'invalid_items', '候補が配列でなければエラー'
);

-- ---------------------------------------------------------------
-- 入れるものが無ければ、空の下書きを作らない
-- ---------------------------------------------------------------
-- 4
select is(
  public.add_candidates_to_draft(pg_temp.v('branch'),
    '[{"op":"add","kind":"task","title":"  "},{"op":"update","target_main_item_id":"b9b9b9b9-0000-0000-0000-000000000099","title":"よそ"}]'),
  '{"merge_request_id": null, "status": null, "added": 0, "skipped": 2, "duplicates": 0}'::jsonb,
  '形が合わない候補だけなら、何も入れずに外した件数を返す'
);
-- 5
select is(
  (select count(*)::int from public.merge_requests where branch_id = pg_temp.v('branch')),
  0, '空の下書きは作らない'
);

-- ---------------------------------------------------------------
-- 下書きを作って入れる。対象は同じプロジェクト、根拠は同じブランチのものだけ
-- ---------------------------------------------------------------
-- 6
select is(
  (public.add_candidates_to_draft(pg_temp.v('branch'), jsonb_build_array(
     jsonb_build_object('op', 'add', 'kind', 'decision', 'title', ' 月額 1000 円にする ', 'body', ' 本文 ',
       'source_message_ids', jsonb_build_array(pg_temp.v('msg'), 'd2d2d2d2-0000-0000-0000-000000000002', 'uuidでない')),
     jsonb_build_object('op', 'close', 'target_main_item_id', 'b1b1b1b1-0000-0000-0000-000000000001', 'title', '無視'),
     jsonb_build_object('op', 'update', 'target_main_item_id', 'b9b9b9b9-0000-0000-0000-000000000099', 'title', 'よそ'),
     jsonb_build_object('op', 'update', 'target_main_item_id', 'uuidでない', 'title', '壊れた対象'),
     jsonb_build_object('op', 'remove', 'title', '知らない op')
   )) - 'merge_request_id'),
  '{"status": "draft", "added": 2, "skipped": 3, "duplicates": 0}'::jsonb,
  '下書きを作って 2 件入れ、別プロジェクトの対象・壊れた対象・知らない op は外す'
);
-- 7
select is(
  (select row(r.status, r.created_by, count(i.id))::text
   from public.merge_requests r join public.merge_request_items i on i.merge_request_id = r.id
   where r.branch_id = pg_temp.v('branch')
   group by r.status, r.created_by),
  row('draft'::public.merge_request_status, '22222222-2222-2222-2222-222222222222'::uuid, 2::bigint)::text,
  '下書きは呼んだ人が作った 1 つだけで、項目が 2 件ある'
);
-- 8
select is(
  (select row(i.kind, i.title, i.body, i.source_message_ids)::text
   from public.merge_request_items i join public.merge_requests r on r.id = i.merge_request_id
   where r.branch_id = pg_temp.v('branch') and i.op = 'add'),
  row('decision'::public.main_item_kind, '月額 1000 円にする', '本文', array[pg_temp.v('msg')])::text,
  'タイトル・本文は前後の空白を除き、根拠は同じブランチのメッセージだけ残す'
);
-- 9
select is(
  (select row(i.target_main_item_id, i.title, i.kind)::text
   from public.merge_request_items i join public.merge_requests r on r.id = i.merge_request_id
   where r.branch_id = pg_temp.v('branch') and i.op = 'close'),
  row('b1b1b1b1-0000-0000-0000-000000000001'::uuid, null::text, null::public.main_item_kind)::text,
  '完了の候補は対象だけを持つ（タイトルは入れない）'
);

-- ---------------------------------------------------------------
-- 重なりは入れない（今ある項目と、候補どうし）
-- ---------------------------------------------------------------
-- 10
select is(
  (public.add_candidates_to_draft(pg_temp.v('branch'), jsonb_build_array(
     jsonb_build_object('op', 'add', 'kind', 'decision', 'title', '月額   1000 円にする'),
     jsonb_build_object('op', 'close', 'target_main_item_id', 'b1b1b1b1-0000-0000-0000-000000000001'),
     jsonb_build_object('op', 'add', 'kind', 'task', 'title', '無料枠は 5 つ'),
     jsonb_build_object('op', 'add', 'kind', 'task', 'title', '無料枠は  5 つ ')
   )) - 'merge_request_id'),
  '{"status": "draft", "added": 1, "skipped": 0, "duplicates": 3}'::jsonb,
  '空白の数だけ違うタイトル・同じ対象の完了・候補どうしの重なりは入れない'
);
-- 11
select is(
  (public.add_candidates_to_draft(pg_temp.v('branch'), jsonb_build_array(
     jsonb_build_object('op', 'update', 'target_main_item_id', 'b1b1b1b1-0000-0000-0000-000000000001',
       'title', '月額 1000 円にする', 'kind', 'しらない種類', 'body', '  ')
   )) ->> 'added'),
  '1', 'タイトルが同じでも op が違えば入れる'
);
-- 12
select is(
  (select row(i.kind, i.body)::text
   from public.merge_request_items i join public.merge_requests r on r.id = i.merge_request_id
   where r.branch_id = pg_temp.v('branch') and i.op = 'update'),
  row(null::public.main_item_kind, null::text)::text,
  '更新の候補の知らない種類・空の本文は入れない（変えない）'
);
-- 13
select is(
  (select count(*)::int from public.merge_request_items i join public.merge_requests r on r.id = i.merge_request_id
   where r.branch_id = pg_temp.v('branch')),
  4, '下書きの項目は 4 件'
);
-- 14
select is(
  (select count(*)::int from public.merge_requests where branch_id = pg_temp.v('branch')),
  1, '何度呼んでも下書きは 1 つ'
);

-- ---------------------------------------------------------------
-- レビュー待ち（open）があれば入れずに、その id を返す
-- ---------------------------------------------------------------
insert into t select 'mr', id::text from public.merge_requests where branch_id = pg_temp.v('branch');
select public.open_merge_request(pg_temp.v('mr'));
-- 15
select is(
  public.add_candidates_to_draft(pg_temp.v('branch'),
    '[{"op":"add","kind":"pending","title":"レビュー中に足す"}]'),
  jsonb_build_object('merge_request_id', pg_temp.v('mr'), 'status', 'open', 'added', 0, 'skipped', 0, 'duplicates', 0),
  'レビュー待ちがあれば何も入れず、その id と open を返す'
);
-- 16
select is(
  (select count(*)::int from public.merge_request_items where merge_request_id = pg_temp.v('mr')),
  4, 'レビュー待ちのマージ依頼の項目は増えない'
);

-- ---------------------------------------------------------------
-- マージ済み・クローズのブランチには入れない
-- ---------------------------------------------------------------
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select public.reject_merge_request(pg_temp.v('mr'));
update public.branches set state = 'closed' where id = pg_temp.v('branch');
select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 17
select throws_ok(
  format($$ select public.add_candidates_to_draft(%L, '[{"op":"add","kind":"task","title":"閉じた後"}]') $$, pg_temp.v('branch')),
  '55000', 'branch_closed', 'クローズのブランチには入れられない'
);
-- 18
select is(
  (select count(*)::int from public.merge_requests where branch_id = pg_temp.v('branch') and status in ('draft', 'open')),
  0, 'クローズのブランチに下書きは作られない'
);

-- 別のブランチ（議論中）には、そのブランチの発言だけが根拠に残る
-- 19
select is(
  (public.add_candidates_to_draft('c2c2c2c2-0000-0000-0000-000000000002', jsonb_build_array(
     jsonb_build_object('op', 'add', 'kind', 'task', 'title', '別の相談の結論',
       'source_message_ids', jsonb_build_array(pg_temp.v('msg'), 'd2d2d2d2-0000-0000-0000-000000000002'))
   )) ->> 'added'),
  '1', '別のブランチにも入れられる'
);
-- 20
select is(
  (select i.source_message_ids from public.merge_request_items i
   join public.merge_requests r on r.id = i.merge_request_id
   where r.branch_id = 'c2c2c2c2-0000-0000-0000-000000000002'),
  array['d2d2d2d2-0000-0000-0000-000000000002'::uuid],
  'ほかのブランチ（議事録）の発言は根拠に入らない'
);

-- ---------------------------------------------------------------
-- 指摘7：サービスロールなど auth.uid() が無いときに足した項目は、手での変更にしない
-- ---------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
insert into public.main_items (id, project_id, kind, title)
values ('b1b1b1b1-0000-0000-0000-000000000003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'task', 'サービスロールで足す');
-- 21
select is(
  (select row(op, manual, changed_by)::text from public.main_history
   where main_item_id = 'b1b1b1b1-0000-0000-0000-000000000003'),
  row('add'::public.merge_op, false, null::uuid)::text,
  'auth.uid() が無いときの作った履歴は manual = false（「（退会したユーザー）が」と出さない）'
);
-- 22
select is(
  (select row(manual, changed_by)::text from public.main_history
   where main_item_id = 'b1b1b1b1-0000-0000-0000-000000000001' and op = 'add'),
  row(true, '11111111-1111-1111-1111-111111111111'::uuid)::text,
  'ログインした人が足した項目は、今までどおり manual = true と足した人'
);

select * from finish();
rollback;
