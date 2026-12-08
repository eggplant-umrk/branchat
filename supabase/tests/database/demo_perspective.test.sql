-- デモの視点の切り替えのテスト（pgTAP）。migration 20261129000030_demo_perspective
-- 人：normal（ふつうのアカウント）、o1（営業のデモを作った人＝反映する側）、m1（o1 の 2 人目＝出す側）、
--     x1（自分の営業のデモを持つ別の人）、o2（dev のデモを作った人）、y1（どのプロジェクトにも入っていない匿名の人）

begin;
create extension if not exists pgtap with schema extensions;

select plan(42);

-- ---------------------------------------------------------------
-- 準備
-- ---------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role, is_anonymous)
values
  ('11111111-1111-1111-1111-111111111111', 'normal@test.local', '{}', 'authenticated', 'authenticated', false),
  ('c1c1c1c1-1111-1111-1111-111111111111', null, '{}', 'authenticated', 'authenticated', true),
  ('c2c2c2c2-2222-2222-2222-222222222222', null, '{}', 'authenticated', 'authenticated', true),
  ('c3c3c3c3-3333-3333-3333-333333333333', null, '{}', 'authenticated', 'authenticated', true),
  ('c4c4c4c4-4444-4444-4444-444444444444', null, '{}', 'authenticated', 'authenticated', true),
  ('c5c5c5c5-5555-5555-5555-555555555555', null, '{}', 'authenticated', 'authenticated', true);

create or replace function pg_temp.login(p_user uuid, p_anonymous boolean default false) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           json_build_object('sub', p_user, 'role', 'authenticated', 'is_anonymous', p_anonymous)::text, true);
$$;

create temp table codes (name text primary key, code text);
create temp table demos (name text primary key, id uuid);
grant select, insert, update on codes, demos to authenticated;

-- o1：営業のデモ、x1：営業のデモ、o2：dev のデモ
select pg_temp.login('c1c1c1c1-1111-1111-1111-111111111111', true);
insert into demos values ('o1', public.create_demo_project('sales'));
select pg_temp.login('c3c3c3c3-3333-3333-3333-333333333333', true);
insert into demos values ('x1', public.create_demo_project('sales'));
select pg_temp.login('c4c4c4c4-4444-4444-4444-444444444444', true);
insert into demos values ('o2', public.create_demo_project('dev'));

-- ---------------------------------------------------------------
-- 作りの確認
-- ---------------------------------------------------------------
reset role;
-- 1
select ok(
  (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""'])
   from pg_proc p
   where p.oid in ('public.issue_demo_partner_code(uuid)'::regprocedure, 'public.join_demo_project(text)'::regprocedure)),
  '合言葉を出す・入る RPC は security definer で search_path を固定している'
);
-- 2
select ok(
  not has_function_privilege('anon', 'public.issue_demo_partner_code(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.join_demo_project(text)', 'execute')
  and has_function_privilege('authenticated', 'public.issue_demo_partner_code(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.join_demo_project(text)', 'execute'),
  'ログインしていない人は呼べない。ログインした人は呼べる'
);
-- 3
select ok(
  not has_function_privilege('authenticated', 'public.demo_mark_agent_request(uuid, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.demo_mark_agent_request(uuid, uuid)', 'execute'),
  '見本を AI セッションが出した形にする関数は画面から呼べない'
);
-- 4
select ok(
  not has_table_privilege('authenticated', 'public.demo_partner_invites', 'select')
  and not has_table_privilege('authenticated', 'public.demo_partner_invites', 'insert')
  and not has_table_privilege('authenticated', 'public.demo_partners', 'select')
  and not has_table_privilege('authenticated', 'public.demo_partners', 'insert')
  and not has_table_privilege('anon', 'public.demo_partners', 'select'),
  '合言葉・組んだ相手の表は画面から読めない・書けない'
);

-- ---------------------------------------------------------------
-- 合言葉を出せるのは、自分が作ったデモ（営業・PTA）の owner だけ
-- ---------------------------------------------------------------
select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 5
select throws_ok(
  $$select public.issue_demo_partner_code((select id from demos where name = 'o1'))$$,
  '42501', 'not_anonymous',
  'ふつうのアカウントは合言葉を出せない'
);
select pg_temp.login('c3c3c3c3-3333-3333-3333-333333333333', true);
-- 6
select throws_ok(
  $$select public.issue_demo_partner_code((select id from demos where name = 'o1'))$$,
  '42501', 'demo_not_allowed',
  'ほかの人のデモの合言葉は出せない'
);
select pg_temp.login('c4c4c4c4-4444-4444-4444-444444444444', true);
-- 7
select throws_ok(
  $$select public.issue_demo_partner_code((select id from demos where name = 'o2'))$$,
  '42501', 'demo_not_allowed',
  'dev のデモには 2 人目を入れない（切り替え無し）'
);

select pg_temp.login('c1c1c1c1-1111-1111-1111-111111111111', true);
insert into codes values ('o1', public.issue_demo_partner_code((select id from demos where name = 'o1')));
-- 8
select ok((select code like 'bcd\_%' and char_length(code) > 60 from codes where name = 'o1'), 'owner は合言葉を出せる');
reset role;
-- 9
select is(
  (select count(*)::int from public.demo_partner_invites i, codes c
   where c.name = 'o1' and i.code_hash = c.code),
  0, 'DB には合言葉そのものは置かない（ハッシュだけ）'
);

-- ---------------------------------------------------------------
-- 入れるのは、合言葉を知っていて、どのプロジェクトにも入っていない匿名の人だけ
-- ---------------------------------------------------------------
select pg_temp.login('c2c2c2c2-2222-2222-2222-222222222222', true);
-- 10
select throws_ok(
  $$select public.join_demo_project('bcd_wrong')$$,
  '22023', 'invalid_code',
  '違う合言葉では入れない'
);
select pg_temp.login('c3c3c3c3-3333-3333-3333-333333333333', true);
-- 11
select throws_ok(
  $$select public.join_demo_project((select code from codes where name = 'o1'))$$,
  '42501', 'demo_not_allowed',
  '自分のデモを持っている人は、合言葉を知っていても入れない'
);
select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 12
select throws_ok(
  $$select public.join_demo_project((select code from codes where name = 'o1'))$$,
  '42501', 'not_anonymous',
  'ふつうのアカウントは入れない'
);
select pg_temp.login('c1c1c1c1-1111-1111-1111-111111111111', true);
-- 13
select throws_ok(
  $$select public.join_demo_project((select code from codes where name = 'o1'))$$,
  '22023', 'invalid_code',
  'owner 自身は自分の合言葉で入れない'
);

select pg_temp.login('c2c2c2c2-2222-2222-2222-222222222222', true);
-- 14
select is(
  public.join_demo_project((select code from codes where name = 'o1')),
  (select id from demos where name = 'o1'),
  '2 人目は合言葉で owner のデモに入れる'
);
reset role;
-- 15
select is(
  (select role::text from public.project_members
   where project_id = (select id from demos where name = 'o1') and user_id = 'c2c2c2c2-2222-2222-2222-222222222222'),
  'member', '2 人目は member（反映はできない）'
);
-- 16
select is(
  (select count(*)::int from public.demo_partner_invites where project_id = (select id from demos where name = 'o1')),
  0, '合言葉は一度きり（使うと消える）'
);
-- 17
select is(
  (select string_agg(display_name, '・' order by display_name) from public.profiles
   where id in ('c1c1c1c1-1111-1111-1111-111111111111', 'c2c2c2c2-2222-2222-2222-222222222222')),
  'PM・営業', '表示名は営業の場面の役割'
);
-- 18
select is(
  (select r.created_by from public.merge_requests r join public.branches b on b.id = r.branch_id
   where b.project_id = (select id from demos where name = 'o1') and r.status = 'open'),
  'c2c2c2c2-2222-2222-2222-222222222222'::uuid,
  '見本の確かめ待ちの反映のお願いは、出す側（2 人目）が出した形'
);
create temp table o1_request as
  select r.id from public.merge_requests r join public.branches b on b.id = r.branch_id
  where b.project_id = (select id from demos where name = 'o1') and r.status = 'open';
grant select on o1_request to authenticated;

-- 同じ合言葉はもう使えない・相手は 1 人まで
select pg_temp.login('c5c5c5c5-5555-5555-5555-555555555555', true);
-- 19
select throws_ok(
  $$select public.join_demo_project((select code from codes where name = 'o1'))$$,
  '22023', 'invalid_code',
  '使い終わった合言葉では、ほかの人は入れない'
);
select pg_temp.login('c1c1c1c1-1111-1111-1111-111111111111', true);
-- 20
select throws_ok(
  $$select public.issue_demo_partner_code((select id from demos where name = 'o1'))$$,
  '42501', 'demo_not_allowed',
  '相手がもういれば、新しい合言葉は出せない（1 人まで）'
);

-- ---------------------------------------------------------------
-- 2 人目にできること・できないこと（権限は本物どおり）
-- ---------------------------------------------------------------
select pg_temp.login('c2c2c2c2-2222-2222-2222-222222222222', true);
-- 21
select ok(
  (select count(*) from public.main_items where project_id = (select id from demos where name = 'o1')) > 0,
  '2 人目は同じプロジェクトの決まったことを見られる'
);
-- 22
select throws_ok(
  $$select public.merge_merge_request((select id from o1_request))$$,
  '42501', 'not_owner',
  '2 人目（member）は反映できない'
);
-- 23
select throws_ok(
  $$select public.create_demo_project('pta')$$,
  '42501', 'demo_partner',
  '2 人目は自分のデモを作れない'
);
-- 24
select throws_ok(
  $$select public.issue_demo_partner_code((select id from demos where name = 'o1'))$$,
  '42501', 'demo_not_allowed',
  '2 人目は合言葉を出せない'
);
-- 25
select lives_ok(
  $$insert into public.messages (branch_id, body)
    select b.id, '営業から一言'
    from public.branches b where b.project_id = (select id from demos where name = 'o1') and b.state = 'discussing' limit 1$$,
  '2 人目は話し合いで発言できる'
);

select pg_temp.login('c1c1c1c1-1111-1111-1111-111111111111', true);
-- 26
select lives_ok(
  $$select public.merge_merge_request((select id from o1_request))$$,
  'owner は 2 人目が出した反映のお願いを反映できる'
);
select pg_temp.login('c2c2c2c2-2222-2222-2222-222222222222', true);
-- 27
select is(
  (select status::text from public.merge_requests where id = (select id from o1_request)),
  'merged', '2 人目からも反映されたのが見える'
);

-- ---------------------------------------------------------------
-- 入り直したら、同じ 2 人目を入れ直せる。ほかの人のデモには入れない
-- ---------------------------------------------------------------
select pg_temp.login('c1c1c1c1-1111-1111-1111-111111111111', true);
update demos set id = public.reset_demo_project() where name = 'o1';
reset role;
-- 28
select is(
  (select count(*)::int from public.project_members where user_id = 'c2c2c2c2-2222-2222-2222-222222222222'),
  0, '入り直すと、2 人目は古いデモと一緒にメンバーでなくなる'
);
-- 29
select is(
  (select display_name from public.profiles where id = 'c1c1c1c1-1111-1111-1111-111111111111'),
  'あなた（デモ）', '作り直すと owner の表示名は「あなた（デモ）」に戻る'
);

-- x1 が合言葉を出しても、o1 と組んだ 2 人目は入れない
select pg_temp.login('c3c3c3c3-3333-3333-3333-333333333333', true);
insert into codes values ('x1', public.issue_demo_partner_code((select id from demos where name = 'x1')));
select pg_temp.login('c2c2c2c2-2222-2222-2222-222222222222', true);
-- 30
select throws_ok(
  $$select public.join_demo_project((select code from codes where name = 'x1'))$$,
  '42501', 'demo_not_allowed',
  '一度組んだ 2 人目は、ほかの人のデモには入れない'
);

select pg_temp.login('c1c1c1c1-1111-1111-1111-111111111111', true);
insert into codes values ('o1-2', public.issue_demo_partner_code((select id from demos where name = 'o1')));
select pg_temp.login('c2c2c2c2-2222-2222-2222-222222222222', true);
-- 31
select is(
  public.join_demo_project((select code from codes where name = 'o1-2')),
  (select id from demos where name = 'o1'),
  '同じ owner の新しいデモには、同じ 2 人目が入り直せる（新しく作らない）'
);

-- 切れた合言葉
reset role;
update public.demo_partner_invites set expires_at = now() - interval '1 minute'
where project_id = (select id from demos where name = 'x1');
select pg_temp.login('c5c5c5c5-5555-5555-5555-555555555555', true);
-- 32
select throws_ok(
  $$select public.join_demo_project((select code from codes where name = 'x1'))$$,
  '22023', 'invalid_code',
  '10 分たった合言葉では入れない'
);

-- PTA：役割の名前
select pg_temp.login('c3c3c3c3-3333-3333-3333-333333333333', true);
update demos set id = public.create_demo_project('pta') where name = 'x1';
insert into codes values ('x1-pta', public.issue_demo_partner_code((select id from demos where name = 'x1')));
select pg_temp.login('c5c5c5c5-5555-5555-5555-555555555555', true);
select public.join_demo_project((select code from codes where name = 'x1-pta'));
reset role;
-- 33
select is(
  (select string_agg(display_name, '・' order by display_name) from public.profiles
   where id in ('c3c3c3c3-3333-3333-3333-333333333333', 'c5c5c5c5-5555-5555-5555-555555555555')),
  '会長・役員', 'PTA の表示名は会長・役員'
);
-- 34
select is(
  (select r.created_by from public.merge_requests r join public.branches b on b.id = r.branch_id
   where b.project_id = (select id from demos where name = 'x1') and r.status = 'open'),
  'c5c5c5c5-5555-5555-5555-555555555555'::uuid,
  'PTA の見本の確かめ待ちの反映のお願いも、出す側が出した形'
);

-- ---------------------------------------------------------------
-- dev：確かめ待ちの反映のお願いは AI セッションが出した形
-- ---------------------------------------------------------------
-- 35
select is(
  (select t.name from public.merge_requests r
   join public.branches b on b.id = r.branch_id
   join public.agent_tokens t on t.id = r.agent_token_id
   where b.project_id = (select id from demos where name = 'o2') and r.status = 'open'),
  'セッション C（DB 担当）', 'dev の見本の反映のお願いは AI セッション（セッション C）から'
);
-- 36
select is(
  (select count(*)::int from public.merge_requests r join public.branches b on b.id = r.branch_id
   where b.project_id = (select id from demos where name = 'o1') and r.agent_token_id is not null),
  0, '営業の見本の反映のお願いには AI セッションの印は付かない'
);
-- 37
select is(
  (select count(*)::int from public.project_members where project_id = (select id from demos where name = 'o2')),
  1, 'dev のデモのメンバーは本人だけ'
);

-- ---------------------------------------------------------------
-- 24 時間で消える：プロジェクトが消えると、2 人目も片付けの対象になる
-- ---------------------------------------------------------------
reset role;
update public.projects set created_at = now() - interval '25 hours' where id = (select id from demos where name = 'o1');
update auth.users set created_at = now() - interval '25 hours'
where id in ('c1c1c1c1-1111-1111-1111-111111111111', 'c2c2c2c2-2222-2222-2222-222222222222');

-- だれかがデモに入ると片付けが走る（1 回目：古いプロジェクトが消える。2 回目：どこにも入っていない匿名ユーザーが消える）
select pg_temp.login('c4c4c4c4-4444-4444-4444-444444444444', true);
select public.create_demo_project('dev');
select public.create_demo_project('dev');
reset role;
-- 38
select is(
  (select count(*)::int from public.projects where id = (select id from demos where name = 'o1')),
  0, '24 時間たったデモのプロジェクトは消える'
);
-- 39
select is(
  (select count(*)::int from auth.users where id = 'c2c2c2c2-2222-2222-2222-222222222222'),
  0, '2 人目（出す側）の匿名ユーザーも 24 時間で消える'
);
-- 40
select is(
  (select count(*)::int from auth.users where id = 'c1c1c1c1-1111-1111-1111-111111111111'),
  0, 'owner の匿名ユーザーも 24 時間で消える'
);
-- 41
select is(
  (select count(*)::int from public.demo_partners where user_id = 'c2c2c2c2-2222-2222-2222-222222222222'),
  0, '組んだ印も一緒に消える'
);
-- 42
select is(
  (select count(*)::int from public.project_members where project_id = (select id from demos where name = 'x1')),
  2, '24 時間たっていないデモと 2 人目はそのまま'
);

select * from finish();
rollback;
