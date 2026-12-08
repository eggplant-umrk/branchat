-- デモの見本の話し合いの並びのテスト（pgTAP）。migration 20261129000035_demo_sample_order
-- 人：o1（営業のデモ＝PM）、m1（o1 の 2 人目＝営業）、o2（PTA のデモ＝会長）、m2（o2 の 2 人目＝役員）、o3（開発者のデモ）

begin;
create extension if not exists pgtap with schema extensions;

select plan(20);

insert into auth.users (id, email, raw_user_meta_data, aud, role, is_anonymous)
values
  ('e1e1e1e1-1111-1111-1111-111111111111', null, '{}', 'authenticated', 'authenticated', true),
  ('e2e2e2e2-2222-2222-2222-222222222222', null, '{}', 'authenticated', 'authenticated', true),
  ('e3e3e3e3-3333-3333-3333-333333333333', null, '{}', 'authenticated', 'authenticated', true),
  ('e4e4e4e4-4444-4444-4444-444444444444', null, '{}', 'authenticated', 'authenticated', true),
  ('e5e5e5e5-5555-5555-5555-555555555555', null, '{}', 'authenticated', 'authenticated', true);

create or replace function pg_temp.login(p_user uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           json_build_object('sub', p_user, 'role', 'authenticated', 'is_anonymous', true)::text, true);
$$;

-- 話し合いの一覧の並び（components/project/branchOrder.ts と同じ：止まっているもの → 話し合い中 → 反映のお願い中 → 反映ずみ、中は新しく動いた順）
create or replace function pg_temp.ordered(p_project uuid) returns text[] language sql as $$
  select array_agg(b.title || '｜' || b.state::text order by
    case
      when b.state in ('discussing', 'merge_pending')
        and coalesce(b.last_message_at, b.created_at) < now() - interval '7 days' then 0
      when b.state = 'discussing' then 1
      when b.state = 'merge_pending' then 2
      else 3
    end,
    coalesce(b.last_message_at, b.created_at) desc)
  from public.branches b
  where b.project_id = p_project;
$$;

-- 0036：見本の日付は入った日から数えるので、題名の日付を「○/○」にして比べる
create or replace function pg_temp.undated(p_titles text[]) returns text[] language sql as $$
  select array_agg(regexp_replace(x.title, '^[0-9]+/[0-9]+ ', '○/○ ') order by x.n)
  from unnest(p_titles) with ordinality x(title, n);
$$;

-- 一覧の 1 つ目の話し合いの、最後の発言
create or replace function pg_temp.first_last_body(p_project uuid) returns text language sql as $$
  select m.body
  from public.messages m join public.branches b on b.id = m.branch_id
  where b.project_id = p_project
    and b.title = split_part((pg_temp.ordered(p_project))[1], '｜', 1)
  order by m.created_at desc
  limit 1;
$$;

-- 時刻がおかしい発言の数：話し合いを作るより前、またはデモを作る（メンバーになる）のと同じか後
create or replace function pg_temp.bad_times(p_project uuid) returns int language sql as $$
  select count(*)::int
  from public.messages m
  join public.branches b on b.id = m.branch_id
  join public.projects p on p.id = b.project_id
  where b.project_id = p_project
    and (m.created_at < b.created_at or m.created_at >= p.created_at
         or exists (select 1 from public.project_members pm
                    where pm.project_id = p.id and m.created_at >= pm.created_at));
$$;

create temp table demos (name text primary key, id uuid);
create temp table codes (name text primary key, code text);
grant select, insert on demos, codes to authenticated;

select pg_temp.login('e1e1e1e1-1111-1111-1111-111111111111');
insert into demos values ('sales', public.create_demo_project('sales'));
select pg_temp.login('e3e3e3e3-3333-3333-3333-333333333333');
insert into demos values ('pta', public.create_demo_project('pta'));
select pg_temp.login('e5e5e5e5-5555-5555-5555-555555555555');
insert into demos values ('dev', public.create_demo_project('dev'));
reset role;

-- ---------------------------------------------------------------
-- 並び・数・状態：1 つ目は会話。話し合いは 4 つで、話し合い中 2・反映のお願い中 1・反映ずみ 1 のまま
-- ---------------------------------------------------------------
-- 1
select is(
  pg_temp.undated(pg_temp.ordered((select id from demos where name = 'sales'))),
  array['導入事例の資料、どれを使うか｜discussing', '○/○ 社内打ち合わせの議事録｜discussing',
        '保守の料金をどうするか｜merge_pending', 'A 社への値引きをどこまで認めるか｜merged'],
  '営業：1 つ目は会話の話し合い（導入事例）、次が議事録。数と状態は元のまま'
);
-- 2
select is(
  pg_temp.undated(pg_temp.ordered((select id from demos where name = 'pta'))),
  array['申し送り書に何を書き足すか｜discussing', '○/○ 運営委員会の議事録｜discussing',
        'もちつき大会の係の割り振り｜merge_pending', '○/○ 運営委員会で決まったこと｜merged'],
  'PTA：1 つ目は会話の話し合い（申し送り書）、次が議事録。数と状態は元のまま'
);
-- 3
select is(
  pg_temp.undated(pg_temp.ordered((select id from demos where name = 'dev'))),
  array['次に出す機能をどれにするか｜discussing', '○/○ 夜の作業の記録｜discussing',
        'DB の表の名前をそろえる｜merge_pending', 'ログインの方式をどうするか｜merged'],
  '開発者：1 つ目は会話の話し合い（次に出す機能）、次が作業の記録。数と状態は元のまま'
);

-- ---------------------------------------------------------------
-- 1 つ目の最後の発言：短い 1 行で、議事録・作業の記録ではない
-- ---------------------------------------------------------------
-- 4
select ok(
  pg_temp.first_last_body((select id from demos where name = 'sales')) ~ '^【企画 鈴木】数字入りの版を金曜（[0-9]+/[0-9]+）までに用意します。$',
  '営業：1 つ目の最後の発言は、鈴木さんの「数字入りの版を金曜までに用意します」'
);
-- 5
select is(
  pg_temp.first_last_body((select id from demos where name = 'pta')),
  '【副会長 鈴木】ベルマークの集計が負担だという声も、書いておきましょうか？',
  'PTA：1 つ目の最後の発言は、鈴木さんの「ベルマークの集計が…」'
);
-- 6
select is(
  pg_temp.first_last_body((select id from demos where name = 'dev')),
  '【自分】試してくれた人の声では、レシートのほうが多かったです。ただ、費用の見積もりはまだです。',
  '開発者：1 つ目の最後の発言は、自分の「試してくれた人の声では…」'
);
-- 7
select is(
  (select count(*)::int from demos d
   where char_length(pg_temp.first_last_body(d.id)) <= 100 and pg_temp.first_last_body(d.id) not like E'%\n%'),
  3,
  'どの場面も、1 つ目の最後の発言は 100 文字以内で改行が無い'
);
-- 8
select is(
  (select count(*)::int from demos d join public.messages m on true join public.branches b on b.id = m.branch_id
   where b.project_id = d.id and b.title = split_part((pg_temp.ordered(d.id))[1], '｜', 1)),
  9,
  'どの場面も、1 つ目の話し合いの発言は 3 つのまま'
);

-- ---------------------------------------------------------------
-- 会話の順は変わらない（最後の発言がほかの発言より後）。反映のお願いも元のまま
-- ---------------------------------------------------------------
-- 9
select is(
  (select array_agg(substring(m.body from '^【([^】]+)】') order by m.created_at)
   from public.messages m join public.branches b on b.id = m.branch_id
   where b.project_id = (select id from demos where name = 'sales') and b.title = '導入事例の資料、どれを使うか'),
  array['企画 鈴木', '営業 田中', '企画 鈴木'],
  '営業：導入事例の会話の順は元のまま'
);
-- 10
select is(
  (select array_agg(substring(m.body from '^【([^】]+)】') order by m.created_at)
   from public.messages m join public.branches b on b.id = m.branch_id
   where b.project_id = (select id from demos where name = 'pta') and b.title = '申し送り書に何を書き足すか'),
  array['書記 伊藤', '会計 高橋', '副会長 鈴木'],
  'PTA：申し送り書の会話の順は元のまま'
);
-- 11
select is(
  (select array_agg(substring(m.body from '^【([^】]+)】') order by m.created_at)
   from public.messages m join public.branches b on b.id = m.branch_id
   where b.project_id = (select id from demos where name = 'dev') and b.title = '次に出す機能をどれにするか'),
  array['自分', 'セッション A（ログイン担当）', '自分'],
  '開発者：次に出す機能の会話の順は元のまま'
);
-- 12
select is(
  (select string_agg(x.name || ':' || x.status || ':' || x.n, ',' order by x.name, x.status)
   from (select d.name, r.status::text as status, count(*) as n
         from demos d join public.branches b on b.project_id = d.id join public.merge_requests r on r.branch_id = b.id
         group by d.name, r.status) x),
  'dev:merged:1,dev:open:1,pta:merged:1,pta:open:1,sales:merged:1,sales:open:1',
  'どの場面も、反映のお願いは確かめ待ち 1・反映ずみ 1 のまま'
);
-- 13
select is(
  (select string_agg(x.name || ':' || x.n, ',' order by x.name)
   from (select d.name, count(*) as n from demos d join public.main_items i on i.project_id = d.id group by d.name) x),
  'dev:5,pta:5,sales:6',
  'どの場面も、決まったことの数は元のまま'
);

-- ---------------------------------------------------------------
-- 「新しい発言」（0034）に数えない：見本の発言はどれもデモを作る（メンバーになる）より前
-- ---------------------------------------------------------------
-- 14
select is(
  (select sum(pg_temp.bad_times(d.id))::int from demos d),
  0,
  'どの発言も、話し合いを作ったときより後で、デモを作る（メンバーになる）より前'
);

select pg_temp.login('e1e1e1e1-1111-1111-1111-111111111111');
insert into codes values ('sales', public.issue_demo_partner_code((select id from demos where name = 'sales')));
select pg_temp.login('e2e2e2e2-2222-2222-2222-222222222222');
select public.join_demo_project((select code from codes where name = 'sales'));
-- 15
select is(
  (select count(*)::int from public.branch_unread_counts((select id from demos where name = 'sales'))),
  0, '営業：2 人目（営業）に見本の発言は新しい発言と数えない'
);
select pg_temp.login('e1e1e1e1-1111-1111-1111-111111111111');
-- 16
select is(
  (select count(*)::int from public.branch_unread_counts((select id from demos where name = 'sales'))),
  0, '営業：作った人（PM）にも数えない'
);

select pg_temp.login('e3e3e3e3-3333-3333-3333-333333333333');
insert into codes values ('pta', public.issue_demo_partner_code((select id from demos where name = 'pta')));
select pg_temp.login('e4e4e4e4-4444-4444-4444-444444444444');
select public.join_demo_project((select code from codes where name = 'pta'));
-- 17
select is(
  (select count(*)::int from public.branch_unread_counts((select id from demos where name = 'pta'))),
  0, 'PTA：2 人目（役員）に見本の発言は新しい発言と数えない'
);
select pg_temp.login('e5e5e5e5-5555-5555-5555-555555555555');
-- 18
select is(
  (select count(*)::int from public.branch_unread_counts((select id from demos where name = 'dev'))),
  0, '開発者：見本の発言は新しい発言と数えない'
);
reset role;

-- ---------------------------------------------------------------
-- 関数の作りは元のまま
-- ---------------------------------------------------------------
-- 19
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('demo_seed_sales', 'demo_seed_pta', 'demo_seed_dev')
     and not p.prosecdef and p.provolatile = 'v' and p.proconfig @> array['search_path=""']
     and pg_get_function_arguments(p.oid) = 'p_project_id uuid, p_uid uuid, p_now timestamp with time zone'
     and pg_get_function_result(p.oid) = 'void'),
  3,
  '見本を入れる関数の引数・戻り値・security・search_path は元のまま'
);
-- 20
select is(
  (select count(*)::int
   from (values ('demo_seed_sales'), ('demo_seed_pta'), ('demo_seed_dev')) f(name),
        (values ('anon'), ('authenticated')) r(name)
   where has_function_privilege(r.name, 'public.' || f.name || '(uuid, uuid, timestamptz)', 'execute')),
  0,
  '見本を入れる関数は画面から呼べない'
);

select * from finish();
rollback;
