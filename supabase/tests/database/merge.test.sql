-- マージ依頼のテスト（pgTAP）。npm run db:test（= supabase test db）／npm run db:test:pglite で流す。
-- 3人：owner（プロジェクトを作る）、member（招待される）、stranger（無関係。自分のプロジェクトを持つ）

begin;
create extension if not exists pgtap with schema extensions;

select plan(47);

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

-- owner のプロジェクト：項目 2 つ、ブランチ 3 つ、メッセージ 1 つ
select pg_temp.login('11111111-1111-1111-1111-111111111111');
insert into public.projects (id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'テストのプロジェクト');
select public.add_member_by_email('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'member@test.local');
insert into public.main_items (id, project_id, kind, title, body)
values
  ('b1b1b1b1-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'task', '料金を決める', 'もとの本文'),
  ('b2b2b2b2-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'pending', '保留していた件', '');
insert into public.branches (id, project_id, title)
values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '料金の相談'),
  ('c2c2c2c2-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '別の相談'),
  ('c3c3c3c3-0000-0000-0000-000000000003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '三つめの相談');
insert into public.messages (id, branch_id, body)
values ('a1a1a1a1-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', '月額 1000 円にしましょう');

-- stranger のプロジェクトと項目
select pg_temp.login('33333333-3333-3333-3333-333333333333');
insert into public.projects (id, name) values ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'stranger のプロジェクト');
insert into public.main_items (id, project_id, kind, title)
values ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'dddddddd-dddd-dddd-dddd-dddddddddddd', 'task', '他人の項目');

-- ---------------------------------------------------------------
-- member：マージ依頼を作って項目を足す
-- ---------------------------------------------------------------
select pg_temp.login('22222222-2222-2222-2222-222222222222');

-- 1
select lives_ok($$
  insert into public.merge_requests (id, branch_id)
  values ('f1f1f1f1-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001')
$$, 'member はマージ依頼を作れる');
-- 2
select is((select status::text from public.merge_requests where id = 'f1f1f1f1-0000-0000-0000-000000000001'),
  'draft', '作ったばかりのマージ依頼は draft');
-- 3
select throws_ok($$
  insert into public.merge_requests (branch_id, status)
  values ('c2c2c2c2-0000-0000-0000-000000000002', 'merged')
$$, '42501', null, 'merged の状態でマージ依頼を作れない');
-- 4
select throws_ok($$
  update public.merge_requests set status = 'merged' where id = 'f1f1f1f1-0000-0000-0000-000000000001'
$$, '42501', null, 'マージ依頼の状態は直接書き換えられない');
-- 5
select throws_ok($$
  insert into public.merge_requests (branch_id) values ('c1c1c1c1-0000-0000-0000-000000000001')
$$, '23505', null, '1 つのブランチに進行中のマージ依頼は 1 つだけ');
-- 6
select lives_ok($$
  insert into public.merge_request_items (id, merge_request_id, op, kind, title, body, assignee_id, source_message_ids)
  values ('91919191-0000-0000-0000-000000000001', 'f1f1f1f1-0000-0000-0000-000000000001', 'add', 'decision',
          '月額 1000 円にする', '会話で決まった', '22222222-2222-2222-2222-222222222222',
          array['a1a1a1a1-0000-0000-0000-000000000001']::uuid[]);
  insert into public.merge_request_items (id, merge_request_id, op, target_main_item_id, title)
  values ('91919191-0000-0000-0000-000000000002', 'f1f1f1f1-0000-0000-0000-000000000001', 'update',
          'b1b1b1b1-0000-0000-0000-000000000001', '料金を 1000 円で確定する');
  -- 保留の項目を完了にするので結論が要る（migration 0015 から）
  insert into public.merge_request_items (id, merge_request_id, op, target_main_item_id, conclusion)
  values ('91919191-0000-0000-0000-000000000003', 'f1f1f1f1-0000-0000-0000-000000000001', 'close',
          'b2b2b2b2-0000-0000-0000-000000000002', '保留をやめて見送る')
$$, 'member は draft のマージ依頼に add / update / close の項目を足せる');

-- 7
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select throws_ok($$ select public.merge_merge_request('f1f1f1f1-0000-0000-0000-000000000001') $$,
  '55000', 'not_open', 'draft のマージ依頼はマージできない');

-- 8
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select throws_ok($$ select public.open_merge_request('f1f1f1f1-0000-0000-0000-000000000001') $$,
  'P0002', 'not_found', '部外者は open にできない（あるかどうかも見せない）');
-- 9
select throws_ok($$ select public.merge_merge_request('00000000-0000-0000-0000-000000000000') $$,
  'P0002', 'not_found', '無いマージ依頼は not_found');

-- ---------------------------------------------------------------
-- 項目の無いマージ依頼・却下
-- ---------------------------------------------------------------
select pg_temp.login('22222222-2222-2222-2222-222222222222');
insert into public.merge_requests (id, branch_id)
values ('f2f2f2f2-0000-0000-0000-000000000002', 'c2c2c2c2-0000-0000-0000-000000000002');

-- 10
select throws_ok($$ select public.open_merge_request('f2f2f2f2-0000-0000-0000-000000000002') $$,
  '55000', 'no_items', '項目の無いマージ依頼は open にできない');
-- 11
select throws_ok($$ select public.reject_merge_request('f2f2f2f2-0000-0000-0000-000000000002') $$,
  '42501', 'not_owner', 'member は却下できない');

select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 12
select is((public.reject_merge_request('f2f2f2f2-0000-0000-0000-000000000002') ->> 'status'),
  'rejected', 'owner は却下できる');
-- 13
select throws_ok($$
  insert into public.merge_request_items (merge_request_id, op, kind, title)
  values ('f2f2f2f2-0000-0000-0000-000000000002', 'add', 'task', '却下の後から足す')
$$, '55000', 'merge_request_locked', '却下したマージ依頼には項目を足せない');
-- 14
select throws_ok($$ select public.open_merge_request('f2f2f2f2-0000-0000-0000-000000000002') $$,
  '55000', 'not_draft', '却下したマージ依頼は open にできない');

-- ---------------------------------------------------------------
-- open にする
-- ---------------------------------------------------------------
select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 15
select is((public.open_merge_request('f1f1f1f1-0000-0000-0000-000000000001') ->> 'status'),
  'open', 'member は draft を open にできる');
-- 16
select is((select status::text from public.merge_requests where id = 'f1f1f1f1-0000-0000-0000-000000000001'),
  'open', 'マージ依頼が open になる');
-- 17
select is((select state::text from public.branches where id = 'c1c1c1c1-0000-0000-0000-000000000001'),
  'merge_pending', 'open にするとブランチは merge_pending');
-- 18
select throws_ok($$ select public.open_merge_request('f1f1f1f1-0000-0000-0000-000000000001') $$,
  '55000', 'not_draft', '2 回は open にできない');

-- ---------------------------------------------------------------
-- マージ：member と部外者はできない、owner はできる
-- ---------------------------------------------------------------
-- 19
select throws_ok($$ select public.merge_merge_request('f1f1f1f1-0000-0000-0000-000000000001') $$,
  '42501', 'not_owner', 'member はマージできない');

select pg_temp.login('33333333-3333-3333-3333-333333333333');
-- 20
select throws_ok($$ select public.merge_merge_request('f1f1f1f1-0000-0000-0000-000000000001') $$,
  'P0002', 'not_found', '部外者はマージできない');

select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 21
select lives_ok($$ select public.merge_merge_request('f1f1f1f1-0000-0000-0000-000000000001') $$,
  'owner は open のマージ依頼をマージできる');
-- 22
select is((select status::text from public.merge_requests where id = 'f1f1f1f1-0000-0000-0000-000000000001'),
  'merged', 'マージ依頼は merged になる');
-- 23
select is((select merged_by from public.merge_requests where id = 'f1f1f1f1-0000-0000-0000-000000000001'),
  '11111111-1111-1111-1111-111111111111'::uuid, 'merged_by はマージした owner');
-- 24
select isnt((select merged_at from public.merge_requests where id = 'f1f1f1f1-0000-0000-0000-000000000001'),
  null, 'merged_at が入る');
-- 25
select is((select state::text from public.branches where id = 'c1c1c1c1-0000-0000-0000-000000000001'),
  'merged', 'ブランチは merged になる');

-- add の結果
-- 26
select is((select count(*)::int from public.main_items
  where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and title = '月額 1000 円にする'
    and kind = 'decision' and status = 'open' and body = '会話で決まった'
    and assignee_id = '22222222-2222-2222-2222-222222222222'),
  1, 'add の項目が main に入る');
-- 27
select is((select source_branch_id from public.main_items where title = '月額 1000 円にする'),
  'c1c1c1c1-0000-0000-0000-000000000001'::uuid, 'add の項目に source_branch_id が入る');
-- 28
select is((select source_message_id from public.main_items where title = '月額 1000 円にする'),
  'a1a1a1a1-0000-0000-0000-000000000001'::uuid, 'add の項目に source_message_id（先頭）が入る');

-- update の結果：指定された列だけ
-- 29
select is((select title from public.main_items where id = 'b1b1b1b1-0000-0000-0000-000000000001'),
  '料金を 1000 円で確定する', 'update で指定した列（タイトル）が変わる');
-- 30
select is((select body || '/' || kind::text || '/' || status::text from public.main_items
  where id = 'b1b1b1b1-0000-0000-0000-000000000001'),
  'もとの本文/task/open', 'update で指定していない列は変わらない');

-- close の結果
-- 31
select is((select status::text from public.main_items where id = 'b2b2b2b2-0000-0000-0000-000000000002'),
  'done', 'close の項目は done になる');

-- 履歴
-- 32
select is((select count(*)::int from public.main_history where merge_request_id = 'f1f1f1f1-0000-0000-0000-000000000001'),
  3, '各変更が main_history に残る');
-- 33
select is((select before ->> 'title' || ' → ' || (after ->> 'title') from public.main_history
  where main_item_id = 'b1b1b1b1-0000-0000-0000-000000000001' and op = 'update'),
  '料金を決める → 料金を 1000 円で確定する', 'update の履歴に変更前と変更後が残る');
-- 34
select is((select count(*)::int from public.main_history h
  join public.main_items i on i.id = h.main_item_id
  where h.op = 'add' and h.before is null and h.after ->> 'title' = '月額 1000 円にする'
    and i.title = '月額 1000 円にする'),
  1, 'add の履歴は変更前が空で、変更後に新しい項目が入る');
-- 35
select is((select (before ->> 'status') || ' → ' || (after ->> 'status') from public.main_history
  where main_item_id = 'b2b2b2b2-0000-0000-0000-000000000002' and op = 'close'),
  'open → done', 'close の履歴に状態の変化が残る');

-- マージの後
-- 36
select throws_ok($$ select public.merge_merge_request('f1f1f1f1-0000-0000-0000-000000000001') $$,
  '55000', 'not_open', '2 回はマージできない');

select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 37
select throws_ok($$
  update public.merge_request_items set title = '後から書き換え' where id = '91919191-0000-0000-0000-000000000001'
$$, '55000', 'merge_request_locked', 'マージ後の項目は書き換えられない');
-- 38
select throws_ok($$
  delete from public.merge_request_items where id = '91919191-0000-0000-0000-000000000002'
$$, '55000', 'merge_request_locked', 'マージ後の項目は消せない');
-- 39
select throws_ok($$
  insert into public.main_history (project_id, op) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'add')
$$, '42501', null, 'main_history には直接書けない');

-- ---------------------------------------------------------------
-- 別プロジェクトの項目は拒否する（入れるときのトリガーを外して、RPC 自体の確認を試す）
-- ---------------------------------------------------------------
reset role;
alter table public.merge_request_items disable trigger merge_request_items_same_project;
insert into public.merge_requests (id, branch_id, created_by)
values ('f3f3f3f3-0000-0000-0000-000000000003', 'c3c3c3c3-0000-0000-0000-000000000003', '22222222-2222-2222-2222-222222222222');
insert into public.merge_request_items (merge_request_id, op, kind, title)
values ('f3f3f3f3-0000-0000-0000-000000000003', 'add', 'task', '一緒に入るはずの項目');
insert into public.merge_request_items (merge_request_id, op, target_main_item_id)
values ('f3f3f3f3-0000-0000-0000-000000000003', 'close', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee');
alter table public.merge_request_items enable trigger merge_request_items_same_project;

select pg_temp.login('22222222-2222-2222-2222-222222222222');
select public.open_merge_request('f3f3f3f3-0000-0000-0000-000000000003');

select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 40
select throws_ok($$ select public.merge_merge_request('f3f3f3f3-0000-0000-0000-000000000003') $$,
  '23514', 'target_not_in_project', '別プロジェクトの項目を含むマージ依頼はマージできない');
-- 41
select is((select count(*)::int from public.main_items where title = '一緒に入るはずの項目'),
  0, '失敗したマージは途中まで反映されない（1 つのトランザクション）');

reset role;
-- 42
select is((select status::text from public.main_items where id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'),
  'open', '別プロジェクトの項目は変わらない');

-- ---------------------------------------------------------------
-- 根拠のメッセージは同じブランチのものだけ
-- ---------------------------------------------------------------
select pg_temp.login('22222222-2222-2222-2222-222222222222');
insert into public.merge_requests (id, branch_id)
values ('f4f4f4f4-0000-0000-0000-000000000004', 'c2c2c2c2-0000-0000-0000-000000000002');
insert into public.merge_request_items (merge_request_id, op, kind, title, source_message_ids)
values ('f4f4f4f4-0000-0000-0000-000000000004', 'add', 'task', '別ブランチの根拠',
        array['a1a1a1a1-0000-0000-0000-000000000001']::uuid[]);
select public.open_merge_request('f4f4f4f4-0000-0000-0000-000000000004');

select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 43
select throws_ok($$ select public.merge_merge_request('f4f4f4f4-0000-0000-0000-000000000004') $$,
  '23514', 'source_not_in_branch', '別のブランチのメッセージを根拠にできない');

select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 44（項目を足せるのは draft だけなので、新しいブランチの draft で確かめる。migration 0009）
insert into public.branches (id, project_id, title)
values ('c4c4c4c4-0000-0000-0000-000000000004', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '四つめの相談');
insert into public.merge_requests (id, branch_id)
values ('f5f5f5f5-0000-0000-0000-000000000005', 'c4c4c4c4-0000-0000-0000-000000000004');
select throws_ok($$
  insert into public.merge_request_items (merge_request_id, op)
  values ('f5f5f5f5-0000-0000-0000-000000000005', 'update')
$$, '23514', 'target_required', 'update / close の項目は対象の main 項目が要る');
select pg_temp.login('11111111-1111-1111-1111-111111111111');

-- ---------------------------------------------------------------
-- マージ済みのマージ依頼があっても、外部キーの連鎖は止めない
-- ---------------------------------------------------------------
-- 45
select lives_ok($$ delete from public.main_items where id = 'b2b2b2b2-0000-0000-0000-000000000002' $$,
  'マージ済みのマージ依頼が指している main 項目も、owner は消せる');
-- 46
-- ※ プロジェクトごと消す場合は、1 つのトランザクションの中で作った行だと外部キーの再確認に引っかかる
--   （PostgreSQL の仕様。別のトランザクションで作った行なら起きない）ので、ここではブランチを消して確かめる
select lives_ok($$ delete from public.branches where id = 'c1c1c1c1-0000-0000-0000-000000000001' $$,
  'マージ済みのマージ依頼があっても、owner はブランチを消せる');
reset role;
-- 47
select is((select count(*)::int from public.merge_request_items where merge_request_id = 'f1f1f1f1-0000-0000-0000-000000000001'),
  0, 'ブランチを消すとマージ依頼の項目も消える');

select * from finish();
rollback;
