-- 場面ごとの見本が入ったデモのテスト（pgTAP）。migration 20261128000023_demo_scenes
-- 人：normal（ふつうのアカウント）、s1（匿名。場面を行き来する人）、s2（匿名。PTA のデモを持ったままの人）

begin;
create extension if not exists pgtap with schema extensions;

select plan(46);

-- ---------------------------------------------------------------
-- 準備
-- ---------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role, is_anonymous)
values
  ('11111111-1111-1111-1111-111111111111', 'normal@test.local', '{}', 'authenticated', 'authenticated', false),
  ('b1b1b1b1-1111-1111-1111-111111111111', null, '{}', 'authenticated', 'authenticated', true),
  ('b2b2b2b2-2222-2222-2222-222222222222', null, '{}', 'authenticated', 'authenticated', true);

create or replace function pg_temp.login(p_user uuid, p_anonymous boolean default false) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           json_build_object('sub', p_user, 'role', 'authenticated', 'is_anonymous', p_anonymous)::text, true);
$$;

-- 場面ごとの数をまとめて見る（RLS を通さずに数える）
create or replace function pg_temp.kind_counts(p_project uuid) returns text language sql as $$
  select string_agg(kind::text || ':' || n, ',' order by kind::text)
  from (select kind, count(*) as n from public.main_items where project_id = p_project group by kind) x;
$$;

-- 一覧の 1 つ目の話し合い（components/project/BranchPanel.tsx の目印と同じ選び方：話し合い中で、いちばん新しく動いたもの）
create or replace function pg_temp.sample_branch(p_project uuid) returns public.branches language sql as $$
  select b.* from public.branches b
  where b.project_id = p_project and b.state = 'discussing'
  order by coalesce(b.last_message_at, b.created_at) desc
  limit 1;
$$;

select pg_temp.login('11111111-1111-1111-1111-111111111111');
insert into public.projects (id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'ふつうのプロジェクト');

-- s2：PTA のデモを持つ
select pg_temp.login('b2b2b2b2-2222-2222-2222-222222222222', true);
create temp table s2_demo as select public.create_demo_project('pta') as id;
grant select on s2_demo to authenticated;

-- ---------------------------------------------------------------
-- 作りの確認
-- ---------------------------------------------------------------
reset role;
-- 1
select ok(
  (select p.prosecdef and p.proconfig @> array['search_path=""']
   from pg_proc p where p.oid = 'public.create_demo_project(text)'::regprocedure),
  'create_demo_project(text) は security definer で search_path を固定している'
);
-- 2
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'create_demo_project'),
  1,
  'create_demo_project は場面つきの 1 つだけ（引数なしの古い形は残っていない）'
);
-- 3
select ok(
  not has_function_privilege('anon', 'public.create_demo_project(text)', 'execute'),
  'ログインしていない人は create_demo_project を呼べない'
);
-- 4
select ok(
  not has_function_privilege('authenticated', 'public.demo_seed_sales(uuid, uuid, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.demo_seed_pta(uuid, uuid, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.demo_seed_dev(uuid, uuid, timestamptz)', 'execute'),
  '見本を入れる関数は画面から呼べない'
);
-- 5
select ok(
  not has_column_privilege('authenticated', 'public.projects', 'demo_scene', 'insert')
  and not has_column_privilege('authenticated', 'public.projects', 'demo_scene', 'update'),
  '画面からは demo_scene を入れられない・変えられない'
);

-- ---------------------------------------------------------------
-- PTA・自治会・サークルの役員会
-- ---------------------------------------------------------------
select pg_temp.login('b1b1b1b1-1111-1111-1111-111111111111', true);
create temp table pta as select public.create_demo_project('pta') as id;
grant select on pta to authenticated;

reset role;
-- 6
select is((select demo_scene from public.projects where id = (select id from pta)), 'pta', 'PTA の場面で作れる');
-- 7
select is((select name from public.projects where id = (select id from pta)), '見本：さくら小 PTA 運営委員会', 'PTA の見本の名前');
-- 8
select is(pg_temp.kind_counts((select id from pta)), 'decision:2,pending:1,task:2', 'PTA：決定 2・タスク 2・保留 1');
-- 9
select is((select count(*)::int from public.branches where project_id = (select id from pta) and state <> 'merged'), 3, 'PTA：話し合いが 3 つ（反映ずみの見本の話し合いは除く。0032）');
-- 10
select is(
  (select count(*)::int from public.branches where project_id = (select id from pta) and origin = 'meeting'),
  1, 'PTA：議事録を貼った話し合いが 1 つ'
);
-- 11
select is(
  (select count(*)::int from public.merge_requests r join public.branches b on b.id = r.branch_id
   where b.project_id = (select id from pta) and r.status = 'open' and b.state = 'merge_pending'),
  1, 'PTA：確かめ待ちの反映のお願いが 1 つ'
);
-- 12
select ok(
  (select bool_and(m.body like '【%】%') from public.messages m join public.branches b on b.id = m.branch_id
   where b.project_id = (select id from pta)),
  'PTA：発言の先頭に話し手の札がある'
);
-- 13
select is((pg_temp.sample_branch((select id from pta))).title, '申し送り書に何を書き足すか', 'PTA：一覧の 1 つ目は会話の話し合い（0035）');
-- 14
select is(
  (select count(*)::int from public.main_history where project_id = (select id from pta) and op = 'add'),
  5, 'PTA：決まったことを足した記録が残っている'
);

-- 同じ場面・場面なしでは作り直さない
select pg_temp.login('b1b1b1b1-1111-1111-1111-111111111111', true);
-- 15
select is(public.create_demo_project('pta'), (select id from pta), '同じ場面を押すと、今のデモをそのまま開く');
-- 16
select is(public.create_demo_project(), (select id from pta), '場面を言わない（入り直す）と、今のデモをそのまま開く');
-- 17
select is(public.create_demo_project(null), (select id from pta), 'null も今のデモをそのまま開く');

-- 見本の反映のお願いを反映できる
-- 18
select lives_ok(
  format(
    'select public.merge_merge_request(%L)',
    (select r.id from public.merge_requests r join public.branches b on b.id = r.branch_id
     where b.project_id = (select id from pta) and r.status = 'open')
  ),
  'PTA：見本の反映のお願いを反映できる'
);

-- ---------------------------------------------------------------
-- 別の場面を押す → 古いデモを消して作り直す（AI を並べる開発者）
-- ---------------------------------------------------------------
create temp table dev as select public.create_demo_project('dev') as id;
grant select on dev to authenticated;
-- 19
select isnt((select id from dev), (select id from pta), '別の場面を押すと、新しいデモができる');

reset role;
-- 20
select is((select count(*)::int from public.projects where id = (select id from pta)), 0, '古い PTA のデモは消えた');
-- 21
select is(
  (select count(*)::int from public.projects where is_demo and created_by = 'b1b1b1b1-1111-1111-1111-111111111111'),
  1, '作り直しても 1 人 1 つのまま'
);
-- 22
select is((select count(*)::int from public.projects where id = (select id from s2_demo)), 1, 'ほかの人のデモは消えない');
-- 23
select is(
  (select count(*)::int from public.projects where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  1, 'ふつうのプロジェクトは消えない'
);
-- 24
select is((select demo_scene from public.projects where id = (select id from dev)), 'dev', '開発者の場面で作れる');
-- 25
select is((select name from public.projects where id = (select id from dev)), '見本：家計簿アプリの開発（AI 3 体で並行）', '開発者の見本の名前');
-- 26
select is(pg_temp.kind_counts((select id from dev)), 'decision:2,pending:1,task:2', '開発者：決定 2・タスク 2・保留 1');
-- 27
select is((select count(*)::int from public.branches where project_id = (select id from dev) and state <> 'merged'), 3, '開発者：話し合いが 3 つ（反映ずみの見本の話し合いは除く。0032）');
-- 28
select is(
  (select count(*)::int from public.branches where project_id = (select id from dev) and origin = 'meeting'),
  1, '開発者：作業の記録を貼った話し合いが 1 つ'
);
-- 29
select is(
  (select count(*)::int from public.merge_requests r join public.branches b on b.id = r.branch_id
   where b.project_id = (select id from dev) and r.status = 'open' and b.state = 'merge_pending'),
  1, '開発者：確かめ待ちの反映のお願いが 1 つ'
);
-- 30
select ok(
  (select bool_and(m.body like '【%】%') from public.messages m join public.branches b on b.id = m.branch_id
   where b.project_id = (select id from dev)),
  '開発者：発言の先頭に話し手の札がある'
);
-- 31
select ok(
  (select count(*) > 0 from public.messages m join public.branches b on b.id = m.branch_id
   where b.project_id = (select id from dev) and m.body like '【セッション %】%'),
  '開発者：AI のセッションの発言が入っている'
);
-- 32
select is((pg_temp.sample_branch((select id from dev))).title, '次に出す機能をどれにするか', '開発者：一覧の 1 つ目は会話の話し合い（0035）');
-- 33
select is(
  (select count(*)::int from public.profiles where id = 'b1b1b1b1-1111-1111-1111-111111111111' and display_name = 'あなた（デモ）'),
  1, '作り直しても表示名は「あなた（デモ）」'
);

-- ---------------------------------------------------------------
-- 知らない場面は営業（今の dev とは違うので作り直す）
-- ---------------------------------------------------------------
select pg_temp.login('b1b1b1b1-1111-1111-1111-111111111111', true);
create temp table sales as select public.create_demo_project('xyz') as id;
grant select on sales to authenticated;
-- 34
select is(public.create_demo_project('sales'), (select id from sales), '知らない場面で作ったものは営業の見本（sales を押しても同じものを開く）');
-- 35
select is(public.create_demo_project(), (select id from sales), '場面を言わないと、今の営業のデモを開く');

reset role;
-- 36
select is((select demo_scene from public.projects where id = (select id from sales)), 'sales', '知らない値は sales');
-- 37
select is((select name from public.projects where id = (select id from sales)), '見本：A 社への新サービスの提案', '営業の見本の名前は今までどおり');
-- 38
select is(pg_temp.kind_counts((select id from sales)), 'decision:3,pending:1,task:2', '営業：決定 3・タスク 2・保留 1（0024 で結論の出た保留を決定にした）');
-- 39
select is((select count(*)::int from public.branches where project_id = (select id from sales) and state <> 'merged'), 3, '営業：話し合いが 3 つ（反映ずみの見本の話し合いは除く。0032）');
-- 40
select is((pg_temp.sample_branch((select id from sales))).title, '導入事例の資料、どれを使うか', '営業：一覧の 1 つ目は会話の話し合い（0035）');
-- 41
select is((select count(*)::int from public.projects where id = (select id from dev)), 0, '開発者のデモは消えた');

-- ---------------------------------------------------------------
-- 匿名でない人・場面を言わない新しい人
-- ---------------------------------------------------------------
select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 42
select throws_ok(
  $$select public.create_demo_project('pta')$$,
  '42501', 'not_anonymous',
  'ふつうのアカウントは、どの場面でもデモを作れない'
);
-- 43
select throws_ok(
  $$insert into public.projects (name, demo_scene) values ('場面を付けたい', 'pta')$$,
  '42501', null,
  '画面から demo_scene を付けてプロジェクトを作れない'
);

reset role;
insert into auth.users (id, email, raw_user_meta_data, aud, role, is_anonymous)
values ('b3b3b3b3-3333-3333-3333-333333333333', null, '{}', 'authenticated', 'authenticated', true);
select pg_temp.login('b3b3b3b3-3333-3333-3333-333333333333', true);
create temp table fresh as select public.create_demo_project() as id;
grant select on fresh to authenticated;
reset role;
-- 44
select is((select demo_scene from public.projects where id = (select id from fresh)), 'sales', '場面を言わない新しい人は営業の見本');
-- 45
select ok(
  (select bool_and(check_value) from (
     select exists (
       select 1 from public.projects p
       where p.is_demo and p.demo_scene is null
     ) = false as check_value
  ) x),
  'デモのプロジェクトには、どれも場面の印がある'
);
-- 46
select is(
  (select count(*)::int from public.projects where not is_demo and demo_scene is not null),
  0, 'ふつうのプロジェクトには場面の印が無い'
);

select * from finish();
rollback;
