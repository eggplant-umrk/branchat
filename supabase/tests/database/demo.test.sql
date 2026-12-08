-- デモの入口のテスト（pgTAP）。migration 20261128000019_demo
-- 人：normal（ふつうのアカウント。自分のプロジェクトを持つ）、anon1・anon2（匿名ログインの人）、
--     old_anon（24 時間より前に匿名ログインした人。古いデモのプロジェクトを持つ）、
--     lonely_anon（24 時間より前に匿名ログインしたが、どのプロジェクトにも入っていない人）

begin;
create extension if not exists pgtap with schema extensions;

select plan(36);

-- ---------------------------------------------------------------
-- 準備
-- ---------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role, is_anonymous)
values
  ('11111111-1111-1111-1111-111111111111', 'normal@test.local', '{}', 'authenticated', 'authenticated', false),
  ('a1a1a1a1-1111-1111-1111-111111111111', null, '{}', 'authenticated', 'authenticated', true),
  ('a2a2a2a2-2222-2222-2222-222222222222', null, '{"display_name":"見学の人"}', 'authenticated', 'authenticated', true),
  ('a3a3a3a3-3333-3333-3333-333333333333', null, '{}', 'authenticated', 'authenticated', true),
  ('a4a4a4a4-4444-4444-4444-444444444444', null, '{}', 'authenticated', 'authenticated', true);

-- ログイン（匿名の人は JWT に is_anonymous: true が入る）
create or replace function pg_temp.login(p_user uuid, p_anonymous boolean default false) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           json_build_object('sub', p_user, 'role', 'authenticated', 'is_anonymous', p_anonymous)::text, true);
$$;

-- normal：ふつうのプロジェクト（あとで 3 日前に作ったことにする）
select pg_temp.login('11111111-1111-1111-1111-111111111111');
insert into public.projects (id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'ふつうのプロジェクト');

-- old_anon：デモのプロジェクトを作る（あとで 25 時間前に作ったことにする）
select pg_temp.login('a3a3a3a3-3333-3333-3333-333333333333', true);
create temp table old_demo as select public.create_demo_project() as id;
grant select on old_demo to authenticated;

reset role;
update public.projects set created_at = now() - interval '3 days'
where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
update public.projects set created_at = now() - interval '25 hours' where id = (select id from old_demo);
update auth.users set created_at = now() - interval '2 days'
where id in ('a3a3a3a3-3333-3333-3333-333333333333', 'a4a4a4a4-4444-4444-4444-444444444444');

-- ---------------------------------------------------------------
-- 作りの確認
-- ---------------------------------------------------------------
-- 1
select is(
  (select column_default from information_schema.columns
   where table_schema = 'public' and table_name = 'projects' and column_name = 'is_demo'),
  'false',
  'projects.is_demo の既定は false'
);
-- 2
select ok(
  (select p.prosecdef and p.proconfig @> array['search_path=""']
   from pg_proc p where p.oid = 'public.create_demo_project(text)'::regprocedure),
  'create_demo_project は security definer で search_path を固定している'
);
-- 3
select ok(
  not has_function_privilege('anon', 'public.create_demo_project(text)', 'execute'),
  'ログインしていない人（anon）は create_demo_project を呼べない'
);
-- 4
select ok(
  not has_column_privilege('authenticated', 'public.projects', 'is_demo', 'insert')
  and not has_column_privilege('authenticated', 'public.projects', 'is_demo', 'update'),
  '画面からは is_demo を入れられない・変えられない'
);

-- ---------------------------------------------------------------
-- ふつうのアカウント
-- ---------------------------------------------------------------
select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 5
select is(public.is_anonymous_user(), false, 'ふつうのアカウントは匿名とみなさない');
-- 6
select throws_ok(
  'select public.create_demo_project()',
  '42501', 'not_anonymous',
  'ふつうのアカウントはデモのプロジェクトを作れない'
);
-- 7
select throws_ok(
  $$insert into public.projects (name, is_demo) values ('印を付けたい', true)$$,
  '42501', null,
  'ふつうのアカウントも、is_demo を付けてプロジェクトを作れない'
);
-- 8
select lives_ok(
  $$insert into public.projects (name) values ('ふつうに作る')$$,
  'ふつうのアカウントは今までどおりプロジェクトを作れる'
);

-- ---------------------------------------------------------------
-- 匿名の人（anon1）がデモに入る
-- ---------------------------------------------------------------
select pg_temp.login('a1a1a1a1-1111-1111-1111-111111111111', true);
-- 9
select is(public.is_anonymous_user(), true, '匿名ログインの人は匿名とみなす');

create temp table demo1 as select public.create_demo_project() as id;
-- 10
select ok((select id from demo1) is not null, '匿名の人はデモのプロジェクトを作れる');
-- 11
select is(
  (select is_demo from public.projects where id = (select id from demo1)),
  true,
  '作ったプロジェクトにはデモの印が付いている'
);
-- 12
select is(
  (select role::text from public.project_members
   where project_id = (select id from demo1) and user_id = 'a1a1a1a1-1111-1111-1111-111111111111'),
  'owner',
  'デモの人は自分のデモのプロジェクトの owner'
);
-- 13
select is(
  (select display_name from public.profiles where id = 'a1a1a1a1-1111-1111-1111-111111111111'),
  'あなた（デモ）',
  '名前が空の匿名の人は「あなた（デモ）」になる'
);
-- 14
select is(public.create_demo_project(), (select id from demo1), '2 回目は同じプロジェクトを返す（1 人 1 つまで）');
-- 15
select is(
  (select count(*)::int from public.projects where is_demo),
  1,
  'デモの人に見えるデモのプロジェクトは自分の 1 つだけ'
);

-- 見本のデータ
-- 16
select is(
  (select count(*)::int from public.main_items where project_id = (select id from demo1)),
  6,
  '決まったことが 6 件入っている'
);
-- 17
select is(
  (select array_agg(distinct kind::text order by kind::text) from public.main_items
   where project_id = (select id from demo1)),
  array['decision', 'pending', 'task'],
  '決定・タスク・保留がそろっている'
);
-- 18
select is(
  (select count(*)::int from public.main_items
   where project_id = (select id from demo1) and kind = 'pending' and conclusion is not null),
  0,
  '結論が付いたまま保留になっている項目は無い（0024：結論の出た保留は決定にした）'
);
-- 19
select is(
  (select count(*)::int from public.branches where project_id = (select id from demo1) and state <> 'merged'),
  3,
  '話し合いが 3 本ある（反映ずみの見本の話し合いは除く。0032）'
);
-- 20
select ok(
  (select count(*)::int from public.messages m
   join public.branches b on b.id = m.branch_id
   where b.project_id = (select id from demo1)) >= 8,
  '会話が入っている'
);
-- 21
select ok(
  (select bool_and(m.body like '【%】%') from public.messages m
   join public.branches b on b.id = m.branch_id
   where b.project_id = (select id from demo1)),
  '発言の本文の先頭に、話した見本の人の名前がある'
);
-- 22
select is(
  (select count(*)::int from public.merge_requests r
   join public.branches b on b.id = r.branch_id
   where b.project_id = (select id from demo1) and r.status = 'open' and b.state = 'merge_pending'),
  1,
  '確かめ待ちの反映のお願いが 1 つある'
);
-- 23
select is(
  (select count(*)::int from public.main_history where project_id = (select id from demo1) and op = 'add'),
  6,
  '決まったことを足した記録が残っている'
);

-- デモの人ができないこと
-- 24
select throws_ok(
  $$insert into public.projects (name) values ('デモの人の新しいプロジェクト')$$,
  '42501', null,
  'デモの人は新しいプロジェクトを作れない'
);
-- 25
select throws_ok(
  format('select public.add_member_by_email(%L, %L)', (select id from demo1), 'normal@test.local'),
  '42501', 'demo_not_allowed',
  'デモの人はメンバーを招待できない'
);
-- 26
select throws_ok(
  format('select public.issue_agent_token(%L, %L)', (select id from demo1), 'デモの鍵'),
  '42501', 'demo_not_allowed',
  'デモの人は AI セッションの鍵を発行できない'
);
-- 27
select is(
  (select count(*)::int from public.projects where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  0,
  'デモの人には、ほかの人のプロジェクトは見えない'
);
-- 28
select is(
  (select count(*)::int from public.main_items mi
   join public.projects p on p.id = mi.project_id where not p.is_demo),
  0,
  'デモの人には、ほかの人の決まったことも見えない'
);

-- デモの人は、見本の反映のお願いを反映できる（いちばん見せたい操作）
-- 29
select lives_ok(
  format(
    'select public.merge_merge_request(%L)',
    (select r.id from public.merge_requests r join public.branches b on b.id = r.branch_id
     where b.project_id = (select id from demo1) and r.status = 'open')
  ),
  'デモの人は確かめ待ちの反映のお願いを反映できる'
);

-- ---------------------------------------------------------------
-- 片付け：anon2 がデモに入ると、24 時間たったデモのプロジェクトだけが消える
-- ---------------------------------------------------------------
select pg_temp.login('a2a2a2a2-2222-2222-2222-222222222222', true);
create temp table demo2 as select public.create_demo_project() as id;
-- 30
select isnt((select id from demo2), (select id from demo1), 'anon2 には anon1 とは別のデモのプロジェクトができる');
-- 31
select is(
  (select display_name from public.profiles where id = 'a2a2a2a2-2222-2222-2222-222222222222'),
  '見学の人',
  '名前のある匿名の人の名前は変えない'
);
-- 32
select is(
  (select count(*)::int from public.projects where id = (select id from demo1)),
  0,
  'anon2 には anon1 のデモのプロジェクトは見えない'
);

reset role;
-- 33
select is(
  (select count(*)::int from public.projects where id = (select id from old_demo)),
  0,
  '作ってから 24 時間たったデモのプロジェクトは消えた'
);
-- 34
select is(
  (select count(*)::int from public.projects
   where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' or name = 'ふつうに作る'),
  2,
  'デモの印の無いプロジェクトは、24 時間より古くても消えない'
);
-- 35
select is(
  (select count(*)::int from public.projects where id = (select id from demo1)),
  1,
  '24 時間たっていないデモのプロジェクトは消えない'
);
-- 36
select is(
  (select array_agg(id::text order by id::text) from auth.users
    where is_anonymous and id::text like 'a_a_a_a_-%'),  -- このテストで作った人だけを見る（DB に元からある匿名の人は数えない）
  array['a1a1a1a1-1111-1111-1111-111111111111', 'a2a2a2a2-2222-2222-2222-222222222222'],
  '24 時間たった匿名ユーザー（プロジェクトの無い人）は消え、新しい匿名ユーザーは残る'
);

select * from finish();
rollback;
