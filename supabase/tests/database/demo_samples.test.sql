-- デモの見本の食い違いを直したことのテスト（pgTAP）。migration 20261129000032_demo_samples
-- 人：o1（営業のデモを作った人＝PM）、m1（o1 の 2 人目＝営業）、o2（PTA のデモ＝会長）、m2（o2 の 2 人目＝役員）、o3（開発者のデモ）

begin;
create extension if not exists pgtap with schema extensions;

select plan(24);

insert into auth.users (id, email, raw_user_meta_data, aud, role, is_anonymous)
values
  ('d1d1d1d1-1111-1111-1111-111111111111', null, '{}', 'authenticated', 'authenticated', true),
  ('d2d2d2d2-2222-2222-2222-222222222222', null, '{}', 'authenticated', 'authenticated', true),
  ('d3d3d3d3-3333-3333-3333-333333333333', null, '{}', 'authenticated', 'authenticated', true),
  ('d4d4d4d4-4444-4444-4444-444444444444', null, '{}', 'authenticated', 'authenticated', true),
  ('d5d5d5d5-5555-5555-5555-555555555555', null, '{}', 'authenticated', 'authenticated', true);

create or replace function pg_temp.login(p_user uuid, p_anonymous boolean default false) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           json_build_object('sub', p_user, 'role', 'authenticated', 'is_anonymous', p_anonymous)::text, true);
$$;

-- 変わった記録の画面と同じ「人」：手での変更は変えた人、反映のお願いからの変更は反映した人
create or replace function pg_temp.history_people(p_project uuid) returns int language sql as $$
  select count(distinct case when h.manual then h.changed_by else r.merged_by end)::int
  from public.main_history h
  left join public.merge_requests r on r.id = h.merge_request_id
  where h.project_id = p_project;
$$;

-- 項目の「追加」の記録と、その反映のお願い
create or replace function pg_temp.add_record(p_project uuid, p_title text)
returns table (manual boolean, changed_by uuid, request_status text, created_by uuid, merged_by uuid,
               history_at timestamptz, item_at timestamptz, branch_title text)
language sql as $$
  select h.manual, h.changed_by, r.status::text, r.created_by, r.merged_by, h.created_at, mi.created_at, b.title
  from public.main_history h
  join public.main_items mi on mi.id = h.main_item_id
  left join public.merge_requests r on r.id = h.merge_request_id
  left join public.branches b on b.id = r.branch_id
  where h.project_id = p_project and h.op = 'add' and mi.title = p_title;
$$;

create or replace function pg_temp.sample_branch(p_project uuid) returns text language sql as $$
  select b.title from public.branches b
  where b.project_id = p_project and b.state = 'discussing'
  order by coalesce(b.last_message_at, b.created_at) desc
  limit 1;
$$;

create or replace function pg_temp.bodies(p_project uuid, p_title text) returns text[] language sql as $$
  select array_agg(m.body order by m.created_at)
  from public.messages m join public.branches b on b.id = m.branch_id
  where b.project_id = p_project and b.title = p_title;
$$;

create temp table demos (name text primary key, id uuid);
create temp table codes (name text primary key, code text);
grant select, insert on demos, codes to authenticated;

select pg_temp.login('d1d1d1d1-1111-1111-1111-111111111111', true);
insert into demos values ('sales', public.create_demo_project('sales'));
select pg_temp.login('d3d3d3d3-3333-3333-3333-333333333333', true);
insert into demos values ('pta', public.create_demo_project('pta'));
select pg_temp.login('d5d5d5d5-5555-5555-5555-555555555555', true);
insert into demos values ('dev', public.create_demo_project('dev'));
reset role;

-- ---------------------------------------------------------------
-- 営業：2 人目が入る前
-- ---------------------------------------------------------------
-- 1
select is(
  (select manual from pg_temp.add_record((select id from demos where name = 'sales'), 'A 社への値引きは 5% まで')),
  false,
  '営業：「値引きは 5% まで」（本文：社内打ち合わせで決定）は「項目を追加」ではない'
);
-- 2
select is(
  (select row(request_status, merged_by, branch_title)::text
   from pg_temp.add_record((select id from demos where name = 'sales'), 'A 社への値引きは 5% まで')),
  row('merged', 'd1d1d1d1-1111-1111-1111-111111111111'::uuid, 'A 社への値引きをどこまで認めるか')::text,
  '営業：話し合い「A 社への値引きをどこまで認めるか」の反映のお願いを、PM が反映した記録'
);
-- 3
select ok(
  (select history_at = item_at
   from pg_temp.add_record((select id from demos where name = 'sales'), 'A 社への値引きは 5% まで')),
  '営業：反映の日時は項目の作成日と同じ'
);
-- 4
select ok(
  (select bool_and(m.created_at < r.merged_at)
   from public.messages m
   join public.branches b on b.id = m.branch_id
   join public.merge_requests r on r.branch_id = b.id
   where b.project_id = (select id from demos where name = 'sales') and r.status = 'merged'),
  '営業：反映ずみの話し合いの発言は、反映より前'
);
-- 5
select is(
  pg_temp.sample_branch((select id from demos where name = 'sales')),
  '導入事例の資料、どれを使うか',
  '営業：一覧の 1 つ目は会話の話し合い（0035。反映ずみの見本の話し合いではない）'
);
-- 6
select is(
  (select count(*)::int from public.merge_requests r join public.branches b on b.id = r.branch_id
   where b.project_id = (select id from demos where name = 'sales') and r.status = 'open'),
  1,
  '営業：確かめ待ちの反映のお願いは今までどおり 1 つ'
);

-- ---------------------------------------------------------------
-- 営業：2 人目（営業）が入ったあと
-- ---------------------------------------------------------------
select pg_temp.login('d1d1d1d1-1111-1111-1111-111111111111', true);
insert into codes values ('sales', public.issue_demo_partner_code((select id from demos where name = 'sales')));
select pg_temp.login('d2d2d2d2-2222-2222-2222-222222222222', true);
select public.join_demo_project((select code from codes where name = 'sales'));
reset role;

-- 7
select is(
  (select row(created_by, merged_by)::text
   from pg_temp.add_record((select id from demos where name = 'sales'), 'A 社への値引きは 5% まで')),
  row('d2d2d2d2-2222-2222-2222-222222222222'::uuid, 'd1d1d1d1-1111-1111-1111-111111111111'::uuid)::text,
  '営業：2 人目が入ると、「営業が出した反映のお願いを PM が反映した」記録になる'
);
-- 8
select is(
  (select changed_by from pg_temp.add_record((select id from demos where name = 'sales'), '導入事例の資料をそろえる')),
  'd2d2d2d2-2222-2222-2222-222222222222'::uuid,
  '営業：「導入事例の資料をそろえる」は営業が「項目を追加」で作った記録になる'
);
-- 9
select is(
  pg_temp.history_people((select id from demos where name = 'sales')),
  2,
  '営業：変わった記録の「人」は PM と営業の 2 人'
);
-- 10
select is(
  (select changed_by from pg_temp.add_record((select id from demos where name = 'sales'), 'A 社に見積書を送る')),
  'd1d1d1d1-1111-1111-1111-111111111111'::uuid,
  '営業：PM の項目（見積書）は PM が作ったまま'
);

-- ---------------------------------------------------------------
-- PTA
-- ---------------------------------------------------------------
-- 11
select is(
  (select array_agg(distinct branch_title) from (
     -- 0036：もちつき大会の日は入った日から数えるので、題名の形で探す
     select branch_title from pg_temp.add_record((select id from demos where name = 'pta'),
       (select mi.title from public.main_items mi
        where mi.project_id = (select id from demos where name = 'pta') and mi.title like 'もちつき大会は %に校庭で行う'))
     union all
     select branch_title from pg_temp.add_record((select id from demos where name = 'pta'), 'PTA 会費は来年度も月 200 円のまま')
   ) x),
  array[(select substring(mi.body from '^([0-9]+/[0-9]+) の運営委員会で決定') || ' 運営委員会で決まったこと' from public.main_items mi
         where mi.project_id = (select id from demos where name = 'pta') and mi.title like 'もちつき大会は %に校庭で行う')],
  'PTA：運営委員会で決まった 2 つは、話し合い「○/○ 運営委員会で決まったこと」の反映の記録（日付は項目の文と同じ）'
);
-- 12
select is(
  pg_temp.sample_branch((select id from demos where name = 'pta')),
  '申し送り書に何を書き足すか',
  'PTA：一覧の 1 つ目は会話の話し合い（0035。反映ずみの見本の話し合いではない）'
);

select pg_temp.login('d3d3d3d3-3333-3333-3333-333333333333', true);
insert into codes values ('pta', public.issue_demo_partner_code((select id from demos where name = 'pta')));
select pg_temp.login('d4d4d4d4-4444-4444-4444-444444444444', true);
select public.join_demo_project((select code from codes where name = 'pta'));
reset role;

-- 13
select is(
  (select row(created_by, merged_by)::text
   from pg_temp.add_record((select id from demos where name = 'pta'), 'PTA 会費は来年度も月 200 円のまま')),
  row('d4d4d4d4-4444-4444-4444-444444444444'::uuid, 'd3d3d3d3-3333-3333-3333-333333333333'::uuid)::text,
  'PTA：2 人目が入ると、「役員が出した反映のお願いを会長が反映した」記録になる'
);
-- 14
select is(
  (select changed_by from pg_temp.add_record((select id from demos where name = 'pta'), '来年度への申し送り書をまとめる')),
  'd4d4d4d4-4444-4444-4444-444444444444'::uuid,
  'PTA：「申し送り書をまとめる」は役員が作った記録になる'
);
-- 15
select is(pg_temp.history_people((select id from demos where name = 'pta')), 2, 'PTA：変わった記録の「人」は会長と役員の 2 人');

-- ---------------------------------------------------------------
-- 開発者：AI のセッション A・B・C の言い合いを、自分が裁いて反映する
-- ---------------------------------------------------------------
-- 16
select is(
  (select row(request_status, merged_by, branch_title)::text
   from pg_temp.add_record((select id from demos where name = 'dev'), 'ログインはメールのマジックリンクにする')),
  row('merged', 'd5d5d5d5-5555-5555-5555-555555555555'::uuid, 'ログインの方式をどうするか')::text,
  '開発者：「ログインはマジックリンク」は、話し合い「ログインの方式をどうするか」を自分が反映した記録'
);
-- 17
select is(
  (select count(distinct substring(b from '^【(セッション [A-Z])'))::int
   from unnest(pg_temp.bodies((select id from demos where name = 'dev'), 'ログインの方式をどうするか')) b),
  3,
  '開発者：反映ずみの話し合いでは、セッション A・B・C の 3 体が発言している'
);
-- 18
select ok(
  exists (select 1 from unnest(pg_temp.bodies((select id from demos where name = 'dev'), 'ログインの方式をどうするか')) b
          where b like '【セッション B%】反対です%'),
  '開発者：反映ずみの話し合いで、セッションの意見が分かれている（反対の発言がある）'
);
-- 19
select ok(
  (select b[array_length(b, 1)] like '【自分】マジックリンクにします%'
   from pg_temp.bodies((select id from demos where name = 'dev'), 'ログインの方式をどうするか') b),
  '開発者：最後に自分が裁いている'
);
-- 20
select ok(
  exists (select 1 from unnest(pg_temp.bodies((select id from demos where name = 'dev'), 'DB の表の名前をそろえる')) b
          where b like '【セッション B%単数%')
  and exists (select 1 from unnest(pg_temp.bodies((select id from demos where name = 'dev'), 'DB の表の名前をそろえる')) b
              where b like '【セッション C%】反対です%複数形%'),
  '開発者：確かめ待ちの話し合いでも、セッション B（単数）と C（複数）の意見が分かれている'
);
-- 21
select ok(
  (select b[array_length(b, 1)] like '【自分】表の名前は英語の複数形にそろえます%'
   from pg_temp.bodies((select id from demos where name = 'dev'), 'DB の表の名前をそろえる') b),
  '開発者：確かめ待ちの話し合いも、最後に自分が裁いている'
);
-- 22
select is(
  (select count(*)::int from public.merge_requests r join public.branches b on b.id = r.branch_id
   where b.project_id = (select id from demos where name = 'dev') and r.agent_token_id is not null and r.status = 'open'),
  1,
  '開発者：確かめ待ちの反映のお願いは、今までどおり AI セッションが出した形'
);
-- 23
select is(
  pg_temp.sample_branch((select id from demos where name = 'dev')),
  '次に出す機能をどれにするか',
  '開発者：一覧の 1 つ目は会話の話し合い（0035。反映ずみの見本の話し合いではない）'
);
-- 24
select ok(
  not has_function_privilege('authenticated', 'public.demo_merged_discussion(uuid, uuid, text, text[], timestamptz, interval, uuid[])', 'execute')
  and not has_function_privilege('authenticated', 'public.demo_route_history(uuid, uuid, text)', 'execute')
  and not has_function_privilege('anon', 'public.demo_route_history(uuid, uuid, text)', 'execute'),
  '見本の記録を作る関数は画面から呼べない'
);

select * from finish();
rollback;
