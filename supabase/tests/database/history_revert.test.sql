-- 変わった記録の 1 件を取り消す（revert_main_history。migration 0028）のテスト（pgTAP）
-- 3人：owner（プロジェクトを作る）、member（招待される）、stranger（無関係）
-- ※ 1 つの transaction の中なので、記録の created_at はどれも同じ。「そのあとに変わった」は今の中身との比べで止まる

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

select pg_temp.login('11111111-1111-1111-1111-111111111111');
insert into public.projects (id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '取り消しテスト');
select public.add_member_by_email('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'member@test.local');
insert into public.main_items (id, project_id, kind, title, body)
values
  ('e1e1e1e1-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'task', '見積もりを出す', ''),
  ('e1e1e1e1-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'task', '会場を押さえる', ''),
  ('e1e1e1e1-0000-0000-0000-000000000003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'task', 'チラシを刷る', '');

-- 項目 1 を完了にする（記録 H1）
select public.quick_update_main_item('e1e1e1e1-0000-0000-0000-000000000001', p_status => 'done');

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated;
reset role;
insert into ids values
  ('add1', (select id from public.main_history where main_item_id = 'e1e1e1e1-0000-0000-0000-000000000001' and op = 'add')),
  ('h1', (select id from public.main_history where main_item_id = 'e1e1e1e1-0000-0000-0000-000000000001' and op = 'update'));

-- ---------------------------------------------------------------
-- 作りの確認
-- ---------------------------------------------------------------
-- 1
select ok(
  (select p.prosecdef and p.proconfig @> array['search_path=""']
   from pg_proc p where p.oid = 'public.revert_main_history(uuid)'::regprocedure),
  'revert_main_history は security definer で search_path を固定している'
);
-- 2
select ok(
  not has_function_privilege('anon', 'public.revert_main_history(uuid)', 'execute'),
  'ログインしていない人（anon）は呼べない'
);
-- 3
select ok(
  has_function_privilege('authenticated', 'public.revert_main_history(uuid)', 'execute'),
  'ログインした人は呼べる（だれが取り消せるかは中で確かめる）'
);

-- ---------------------------------------------------------------
-- 権限：owner だけ
-- ---------------------------------------------------------------
-- 4
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select throws_ok(
  format('select public.revert_main_history(%L)', (select id from ids where name = 'h1')),
  'P0002', 'not_found', 'メンバーでない人は取り消せない（記録があるかどうかも見せない）'
);
-- 5
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select throws_ok(
  format('select public.revert_main_history(%L)', (select id from ids where name = 'h1')),
  '42501', 'not_owner', 'メンバー（owner でない人）は取り消せない'
);
-- 6
select is(
  (select status::text from public.main_items where id = 'e1e1e1e1-0000-0000-0000-000000000001'),
  'done', 'メンバーが試しても項目は変わらない'
);
-- 7
select throws_ok($$
  insert into public.main_history (project_id, main_item_id, op, before, after, manual, changed_by, reverts_history_id)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'e1e1e1e1-0000-0000-0000-000000000001', 'update', '{}', '{}', true,
          '22222222-2222-2222-2222-222222222222', (select id from ids where name = 'h1'))
$$, '42501', null, '画面から直接、取り消しの記録は入れられない（RLS）');

-- ---------------------------------------------------------------
-- owner が取り消す
-- ---------------------------------------------------------------
select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 8
select throws_ok(
  format('select public.revert_main_history(%L)', (select id from ids where name = 'add1')),
  '55000', 'cannot_revert_add', '追加の記録は取り消せない（項目を消すことになるため）'
);
-- 9
select throws_ok(
  'select public.revert_main_history(''e1e1e1e1-0000-0000-0000-0000000000ff'')',
  'P0002', 'not_found', '無い記録は not_found'
);
-- 10
select lives_ok(
  format('select public.revert_main_history(%L)', (select id from ids where name = 'h1')),
  'owner は取り消せる'
);
-- 11
select is(
  (select status::text from public.main_items where id = 'e1e1e1e1-0000-0000-0000-000000000001'),
  'open', '取り消すと前の状態（未完了）に戻る'
);
-- 12
select is(
  (select count(*)::int from public.main_history where main_item_id = 'e1e1e1e1-0000-0000-0000-000000000001'),
  3, '取り消しも記録に 1 件増える（追加・完了・取り消し）'
);
-- 13
select ok(
  (select h.op = 'update' and h.manual and h.changed_by = '11111111-1111-1111-1111-111111111111'
          and h.merge_request_id is null
          and h.before ->> 'status' = 'done' and h.after ->> 'status' = 'open'
   from public.main_history h
   where h.reverts_history_id = (select id from ids where name = 'h1')),
  '取り消しの記録に、誰が・どの変更を取り消したか・前と後が残る'
);
-- 14
select throws_ok(
  format('select public.revert_main_history(%L)', (select id from ids where name = 'h1')),
  '23505', 'already_reverted', '同じ変更は 2 回取り消せない'
);
-- 15
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select is(
  (select count(*)::int from public.main_history where reverts_history_id is not null),
  1, 'メンバーにも取り消しの記録が見える'
);

-- ---------------------------------------------------------------
-- そのあとに項目が変わっていたら取り消せない
-- ---------------------------------------------------------------
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select public.quick_update_main_item('e1e1e1e1-0000-0000-0000-000000000002', p_status => 'done');
reset role;
insert into ids values
  ('h2', (select id from public.main_history where main_item_id = 'e1e1e1e1-0000-0000-0000-000000000002' and op = 'update'));
select pg_temp.login('11111111-1111-1111-1111-111111111111');
select public.quick_update_main_item('e1e1e1e1-0000-0000-0000-000000000002',
  p_ball_holder_id => '22222222-2222-2222-2222-222222222222');
reset role;
insert into ids values
  ('h3', (select id from public.main_history
          where main_item_id = 'e1e1e1e1-0000-0000-0000-000000000002' and op = 'update'
            and after ->> 'ball_holder_id' is not null));
select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 16
select throws_ok(
  format('select public.revert_main_history(%L)', (select id from ids where name = 'h2')),
  '55000', 'changed_after', 'そのあとに項目が変わっていたら取り消せない（勝手に上書きしない）'
);
-- 17
select ok(
  (select status = 'done' and ball_holder_id = '22222222-2222-2222-2222-222222222222'
   from public.main_items where id = 'e1e1e1e1-0000-0000-0000-000000000002'),
  '取り消せないときは項目を変えない'
);
-- 18
select lives_ok(
  format('select public.revert_main_history(%L)', (select id from ids where name = 'h3')),
  'いちばん新しい変更は取り消せる'
);
-- 19
select ok(
  (select status = 'done' and ball_holder_id is null
   from public.main_items where id = 'e1e1e1e1-0000-0000-0000-000000000002'),
  '取り消したのは番の人だけで、完了はそのまま'
);

-- ---------------------------------------------------------------
-- 前の番の人がもうメンバーでないとき
-- ---------------------------------------------------------------
select public.quick_update_main_item('e1e1e1e1-0000-0000-0000-000000000003',
  p_ball_holder_id => '22222222-2222-2222-2222-222222222222');
select public.quick_update_main_item('e1e1e1e1-0000-0000-0000-000000000003',
  p_ball_holder_id => '11111111-1111-1111-1111-111111111111');
reset role;
insert into ids values
  ('h4', (select id from public.main_history
          where main_item_id = 'e1e1e1e1-0000-0000-0000-000000000003' and op = 'update'
            and after ->> 'ball_holder_id' = '11111111-1111-1111-1111-111111111111'));
delete from public.project_members
where project_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and user_id = '22222222-2222-2222-2222-222222222222';
select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 20
select throws_ok(
  format('select public.revert_main_history(%L)', (select id from ids where name = 'h4')),
  '23514', 'person_not_member', '前の番の人がもうメンバーでなければ取り消せない'
);
-- 21
select is(
  (select ball_holder_id from public.main_items where id = 'e1e1e1e1-0000-0000-0000-000000000003'),
  '11111111-1111-1111-1111-111111111111'::uuid, 'そのときも項目は変わらない'
);

-- 22
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select is(
  (select count(*)::int from public.main_history),
  0, 'メンバーでない人には記録が見えない'
);

select * from finish();
rollback;
