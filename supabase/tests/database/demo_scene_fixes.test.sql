-- 場面の見本の直しと「入り直す」のテスト（pgTAP）。migration 20261128000024_demo_scene_fixes
-- 人：normal（ふつうのアカウント）、f1（匿名。営業→開発者→入り直す）、f2（匿名。デモを持たずに入り直す）

begin;
create extension if not exists pgtap with schema extensions;

select plan(24);

-- ---------------------------------------------------------------
-- 準備
-- ---------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role, is_anonymous)
values
  ('11111111-1111-1111-1111-111111111111', 'normal@test.local', '{}', 'authenticated', 'authenticated', false),
  ('f1f1f1f1-1111-1111-1111-111111111111', null, '{}', 'authenticated', 'authenticated', true),
  ('f2f2f2f2-2222-2222-2222-222222222222', null, '{}', 'authenticated', 'authenticated', true);

create or replace function pg_temp.login(p_user uuid, p_anonymous boolean default false) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           json_build_object('sub', p_user, 'role', 'authenticated', 'is_anonymous', p_anonymous)::text, true);
$$;

-- 話し合いの題名から、その話し合いの発言をまとめて読む（RLS を通さずに）
create or replace function pg_temp.bodies(p_project uuid, p_branch_title text) returns text language sql as $$
  select string_agg(m.body, E'\n---\n' order by m.created_at)
  from public.messages m join public.branches b on b.id = m.branch_id
  where b.project_id = p_project and b.title ~ ('^' || p_branch_title || '$');  -- 0036：日付の入る題名は [0-9]+/[0-9]+ と書いて探す
$$;

-- 使い方の案内の歩み 1 が指す話し合い（BranchPanel.tsx と同じ選び方）
create or replace function pg_temp.sample_branch(p_project uuid) returns public.branches language sql as $$
  select b.* from public.branches b
  where b.project_id = p_project and b.state = 'discussing'
  order by coalesce(b.last_message_at, b.created_at) desc
  limit 1;
$$;

select pg_temp.login('f1f1f1f1-1111-1111-1111-111111111111', true);
create temp table sales as select public.create_demo_project('sales') as id;
grant select on sales to authenticated;

reset role;

-- ---------------------------------------------------------------
-- 作りの確認
-- ---------------------------------------------------------------
-- 1
select ok(
  (select p.prosecdef and p.proconfig @> array['search_path=""']
   from pg_proc p where p.oid = 'public.reset_demo_project()'::regprocedure),
  'reset_demo_project は security definer で search_path を固定している'
);
-- 2
select ok(
  not has_function_privilege('anon', 'public.reset_demo_project()', 'execute')
  and has_function_privilege('authenticated', 'public.reset_demo_project()', 'execute'),
  'reset_demo_project はログインした人だけが呼べる'
);

-- ---------------------------------------------------------------
-- 営業の見本
-- ---------------------------------------------------------------
-- 3
select ok(
  pg_temp.bodies((select id from sales), '[0-9]+/[0-9]+ 社内打ち合わせの議事録') not like '%次回の打ち合わせ%',
  '営業：議事録から「次回の打ち合わせ」の行を外した'
);
-- 4
select ok(
  pg_temp.bodies((select id from sales), '[0-9]+/[0-9]+ 社内打ち合わせの議事録') ~ '。[0-9]+/[0-9]+（金）までに（鈴木）'
  and pg_temp.bodies((select id from sales), '[0-9]+/[0-9]+ 社内打ち合わせの議事録') not like '%（土）%',
  '営業：議事録の期限は金曜日（土曜日は使わない）'
);
-- 5
select ok(
  pg_temp.bodies((select id from sales), '[0-9]+/[0-9]+ 社内打ち合わせの議事録') like '%おみやげ%'
  and pg_temp.bodies((select id from sales), '[0-9]+/[0-9]+ 社内打ち合わせの議事録') like '%風邪に気をつけましょう%',  -- 0027 で雑談を替えた
  '営業：議事録に、決まったことにならない雑談・相づちの行がある'
);
-- 6
select ok(
  pg_temp.bodies((select id from sales), '[0-9]+/[0-9]+ 社内打ち合わせの議事録') like
    '%。' || (select to_char(due_date, 'FMMM/FMDD') from public.main_items
              where project_id = (select id from sales) and title = '導入事例の資料をそろえる') || '（金）までに%',
  '営業：議事録の期限の日付は、「導入事例の資料をそろえる」の期限（金曜日）と同じ日'
);
-- 7
select is(
  (select extract(isodow from due_date)::int from public.main_items
   where project_id = (select id from sales) and title = '導入事例の資料をそろえる'),
  5,
  '営業：「導入事例の資料をそろえる」の期限は金曜日'
);
-- 8
select ok(
  pg_temp.bodies((select id from sales), '導入事例の資料、どれを使うか') like
    '%金曜（' || (select to_char(due_date, 'FMMM/FMDD') from public.main_items
                 where project_id = (select id from sales) and title = '導入事例の資料をそろえる') || '）までに%',
  '営業：話し合いの「金曜までに」に、タスクの期限と同じ日付が添えてある'
);
-- 9
select is(
  (select count(*)::int from public.main_items
   where project_id = (select id from sales) and kind = 'pending' and conclusion is not null),
  0,
  '営業：結論が付いたまま保留になっている項目は無い'
);
-- 10
select is(
  (select kind::text from public.main_items
   where project_id = (select id from sales) and title = '初回の打ち合わせは対面で行う'),
  'decision',
  '営業：結論の出た「初回の打ち合わせ」は決定になっている'
);

-- ---------------------------------------------------------------
-- 開発者の見本（別の場面を押して作り直す）
-- ---------------------------------------------------------------
select pg_temp.login('f1f1f1f1-1111-1111-1111-111111111111', true);
create temp table dev as select public.create_demo_project('dev') as id;
grant select on dev to authenticated;
reset role;

-- 11
select is(
  (select count(*)::int from public.messages m join public.branches b on b.id = m.branch_id
   where b.project_id = (select id from dev) and m.body ~ '【セッション [A-Z]】'),
  0,
  '開発者：「セッション A」だけの話し手の札は無い'
);
-- 12
select ok(
  (select bool_and(m.body ~ '^【セッション [A-Z]（[^）]+担当）】')
   from public.messages m join public.branches b on b.id = m.branch_id
   where b.project_id = (select id from dev) and m.body like '【セッション%'),
  '開発者：セッションの話し手の札は「セッション A（ログイン担当）」の形'
);
-- 13
select is(
  (select count(*)::int from public.messages m join public.branches b on b.id = m.branch_id
   where b.project_id = (select id from dev)
     and regexp_replace(m.body, 'セッション [A-Z]（', '', 'g') ~ '[A-Z]（'),
  0,
  '開発者：「A（…）」のように、セッションを付けずに呼んでいる所は無い'
);
-- 14
select is(
  (select extract(hour from m.created_at at time zone 'Asia/Tokyo')::int
   from public.messages m join public.branches b on b.id = m.branch_id
   where b.project_id = (select id from dev) and b.title ~ '^[0-9]+/[0-9]+ 夜の作業の記録$'),
  22,
  '開発者：「夜の作業の記録」は夜 22 時（日本時間）の発言'
);
-- 15
select ok(
  (select m.created_at < now() from public.messages m join public.branches b on b.id = m.branch_id
   where b.project_id = (select id from dev) and b.title ~ '^[0-9]+/[0-9]+ 夜の作業の記録$'),
  '開発者：作業の記録の時刻は今より前'
);
-- 16
select is((pg_temp.sample_branch((select id from dev))).title, '次に出す機能をどれにするか', '開発者：一覧の 1 つ目は会話の話し合い（0035）');
-- 17
select ok(
  pg_temp.bodies((select id from dev), '次に出す機能をどれにするか') like '%【自分】試してくれた人の声では%',
  '開発者：「試してくれた人の声では…」は「自分」の発言'
);
-- 18
select ok(
  exists (
    select 1 from regexp_split_to_table(pg_temp.bodies((select id from dev), '[0-9]+/[0-9]+ 夜の作業の記録'), E'\n') as line
    where line like '%Playwright%' and line like '・自分：%' and line not like '%までに書きます%'
  )
  and exists (
    select 1 from regexp_split_to_table(pg_temp.bodies((select id from dev), '[0-9]+/[0-9]+ 夜の作業の記録'), E'\n') as line
    where line ~ '^・セッション B（一覧画面担当）：.*[0-9]+/[0-9]+ までに書きます$' and line not like '%Playwright%'
  ),
  '開発者：「Playwright で書く（決定）」と「最初の 1 本を期限までに書く（作業）」は別の発言・別の行'
);

-- ---------------------------------------------------------------
-- 入り直す：今の場面の見本を作り直す
-- ---------------------------------------------------------------
-- 見本の反映のお願いを反映しておく（入り直したら元に戻ることを確かめる）
select pg_temp.login('f1f1f1f1-1111-1111-1111-111111111111', true);
select public.merge_merge_request(
  (select r.id from public.merge_requests r join public.branches b on b.id = r.branch_id
   where b.project_id = (select id from dev) and r.status = 'open')
);
create temp table dev2 as select public.reset_demo_project() as id;
grant select on dev2 to authenticated;
reset role;

-- 19
select isnt((select id from dev2), (select id from dev), '入り直すと、新しいデモができる');
-- 20
select is(
  (select demo_scene from public.projects where id = (select id from dev2)),
  'dev',
  '入り直しても、場面は今のまま（開発者）'
);
-- 21
select is(
  (select count(*)::int from public.projects where id = (select id from dev)),
  0,
  '入り直すと、前のデモ（反映した項目ごと）は消える'
);
-- 22
select is(
  (select count(*)::int from public.merge_requests r join public.branches b on b.id = r.branch_id
   where b.project_id = (select id from dev2) and r.status = 'open'),
  1,
  '入り直したデモは、新しく入ったのと同じ（確かめ待ちの反映のお願いがまた 1 つ）'
);

-- デモを持っていない人が入り直す：営業の見本
select pg_temp.login('f2f2f2f2-2222-2222-2222-222222222222', true);
create temp table fresh as select public.reset_demo_project() as id;
grant select on fresh to authenticated;
reset role;
-- 23
select is((select demo_scene from public.projects where id = (select id from fresh)), 'sales', 'デモを持たずに入り直すと、営業の見本');

-- ふつうのアカウントは入り直せない
select pg_temp.login('11111111-1111-1111-1111-111111111111');
-- 24
select throws_ok(
  $$select public.reset_demo_project()$$,
  '42501', 'not_anonymous',
  'ふつうのアカウントは入り直せない'
);

select * from finish();
rollback;
