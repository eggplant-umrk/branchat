-- 場面ごとの受け入れ（第3回）の直しのテスト（pgTAP）。migration 20261128000027_accept3_fixes
-- 人：owner（プロジェクトを作る）、member（招待される）、stranger（無関係）、s1（匿名。営業のデモ）、p1（匿名。PTA のデモ）

begin;
create extension if not exists pgtap with schema extensions;

select plan(24);

insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('11111111-1111-1111-1111-111111111111', 'owner@test.local', '{}', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'member@test.local', '{}', 'authenticated', 'authenticated'),
  ('33333333-3333-3333-3333-333333333333', 'stranger@test.local', '{}', 'authenticated', 'authenticated');
insert into auth.users (id, email, raw_user_meta_data, aud, role, is_anonymous)
values
  ('a1a1a1a1-1111-1111-1111-111111111111', null, '{}', 'authenticated', 'authenticated', true),
  ('a2a2a2a2-2222-2222-2222-222222222222', null, '{}', 'authenticated', 'authenticated', true);

create or replace function pg_temp.login(p_user uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;

create or replace function pg_temp.login_anon(p_user uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           json_build_object('sub', p_user, 'role', 'authenticated', 'is_anonymous', true)::text, true);
$$;

select pg_temp.login('11111111-1111-1111-1111-111111111111');
insert into public.projects (id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '作り直し');
select public.add_member_by_email('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'member@test.local');
insert into public.main_items (id, project_id, kind, title)
values ('b1b1b1b1-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'pending', '会場をどこにするか');
insert into public.branches (id, project_id, title)
values ('c1c1c1c1-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '準備の相談');
insert into public.messages (id, branch_id, body)
values ('d1d1d1d1-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', '田中さんが 12/4 までに見積もりを出す');

-- ---------------------------------------------------------------
-- 権限
-- ---------------------------------------------------------------
-- 1
select ok(
  has_function_privilege('authenticated', 'public.redo_ai_draft(uuid, jsonb)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.redo_ai_draft(uuid, jsonb)', 'EXECUTE'),
  'redo_ai_draft：authenticated は呼べて、anon は呼べない'
);
-- 2
select ok(
  not has_column_privilege('authenticated', 'public.merge_request_items', 'from_ai', 'INSERT')
  and not has_column_privilege('authenticated', 'public.merge_request_items', 'from_ai', 'UPDATE'),
  'from_ai は人が直接書けない'
);
-- 3
select pg_temp.login('33333333-3333-3333-3333-333333333333');
select throws_ok(
  $$ select public.redo_ai_draft('c1c1c1c1-0000-0000-0000-000000000001', '[]') $$,
  'P0002', 'not_found', 'メンバーでない人は作り直せない（見つからない扱い）'
);

-- ---------------------------------------------------------------
-- 期限・見直す日・担当を欄に入れる
-- ---------------------------------------------------------------
select pg_temp.login('22222222-2222-2222-2222-222222222222');
select public.add_candidates_to_draft('c1c1c1c1-0000-0000-0000-000000000001', $$[
  {"op":"add","kind":"task","title":"見積もりを出す","due_date":"2026-12-04",
   "assignee_id":"22222222-2222-2222-2222-222222222222","source_message_ids":["d1d1d1d1-0000-0000-0000-000000000001"]},
  {"op":"add","kind":"pending","title":"料金表の改定","next_review_date":"2026-12-10","due_date":"2026-12-11"},
  {"op":"add","kind":"decision","title":"会場は公民館","due_date":"2026-12-01",
   "assignee_id":"33333333-3333-3333-3333-333333333333"},
  {"op":"add","kind":"task","title":"日付が変","due_date":"2026-02-30"}
]$$);

create temp table r as
  select i.* from public.merge_request_items i
  join public.merge_requests m on m.id = i.merge_request_id
  where m.branch_id = 'c1c1c1c1-0000-0000-0000-000000000001';
grant select on r to authenticated;

-- 4
select is(
  (select due_date::text || ' ' || assignee_id::text from r where title = '見積もりを出す'),
  '2026-12-04 22222222-2222-2222-2222-222222222222',
  'やること：期限と担当が欄に入る'
);
-- 5
select is(
  (select coalesce(next_review_date::text, '-') || ' ' || coalesce(due_date::text, '-') from r where title = '料金表の改定'),
  '2026-12-10 -',
  '保留：見直す日が欄に入る（期限は入れない）'
);
-- 6
select is(
  (select coalesce(due_date::text, '-') || ' ' || coalesce(assignee_id::text, '-') from r where title = '会場は公民館'),
  '- -',
  '決定には期限を入れない。メンバーでない人は担当にしない'
);
-- 7
select is((select due_date from r where title = '日付が変'), null::date, '正しくない日付は欄を空にして、項目は入れる');
-- 8
select is((select count(*)::int from r where from_ai), 4, 'AI の候補から入れた項目は from_ai = true');
drop table r;

-- ---------------------------------------------------------------
-- 人が直す・足すと、AI のままの項目ではなくなる
-- ---------------------------------------------------------------
update public.merge_request_items set title = '会場は公民館（第 2 会議室）' where title = '会場は公民館';
insert into public.merge_request_items (merge_request_id, op, kind, title)
select id, 'add', 'task', '手で足した項目' from public.merge_requests
where branch_id = 'c1c1c1c1-0000-0000-0000-000000000001' and status = 'draft';
-- 9
select is(
  (select from_ai from public.merge_request_items where title = '会場は公民館（第 2 会議室）'),
  false,
  '人がタイトルを直すと from_ai = false'
);
-- 10
select is(
  (select from_ai from public.merge_request_items where title = '手で足した項目'),
  false,
  '人が足した項目は from_ai = false'
);
-- 11
update public.merge_request_items set source_message_ids = source_message_ids where title = '見積もりを出す';
select is(
  (select from_ai from public.merge_request_items where title = '見積もりを出す'),
  true,
  '中身の変わらない更新では from_ai は変わらない'
);

-- ---------------------------------------------------------------
-- 作り直す：AI のままの項目を置き換え、人が直した・足した項目は残す
-- ---------------------------------------------------------------
create temp table redo as
  select public.redo_ai_draft('c1c1c1c1-0000-0000-0000-000000000001', $$[
    {"op":"add","kind":"task","title":"見積もりを A 社に出す","due_date":"2026-12-04"},
    {"op":"add","kind":"task","title":"手で足した項目"}
  ]$$) as v;
grant select on redo to authenticated;
-- 12
select is((select (v ->> 'replaced')::int from redo), 3, '作り直し：AI のままの 3 件を消した');
-- 13
select is((select (v ->> 'added')::int from redo), 1, '作り直し：新しい候補を入れた（人の項目と同じものは重なりとして外す）');
-- 14
select is((select (v ->> 'duplicates')::int from redo), 1, '作り直し：人が足した項目と同じ候補は重なりとして数える');
-- 15
select is(
  (select string_agg(title, '／' order by title collate "C") from public.merge_request_items i
   join public.merge_requests m on m.id = i.merge_request_id
   where m.branch_id = 'c1c1c1c1-0000-0000-0000-000000000001'),
  '会場は公民館（第 2 会議室）／手で足した項目／見積もりを A 社に出す',
  '作り直し：重ならず、人が直した・足した項目は残る'
);
-- 16
select is(
  (select (public.redo_ai_draft('c1c1c1c1-0000-0000-0000-000000000001',
     '[{"op":"add","kind":"task","title":"見積もりを A 社に出す（言い直し）"}]') ->> 'replaced')::int),
  1,
  'もう一度作り直しても、前に AI が入れた 1 件だけを置き換える'
);
-- 17
select is(
  (select count(*)::int from public.merge_request_items i
   join public.merge_requests m on m.id = i.merge_request_id
   where m.branch_id = 'c1c1c1c1-0000-0000-0000-000000000001'),
  3,
  '何度作り直しても項目は増えない'
);

-- 確かめ待ち（open）にすると、作り直しても何も消さない
reset role;
update public.merge_requests set status = 'open', opened_at = now()
where branch_id = 'c1c1c1c1-0000-0000-0000-000000000001' and status = 'draft';
select pg_temp.login('22222222-2222-2222-2222-222222222222');
-- 18
select is(
  (select v ->> 'status' || ' ' || (v ->> 'replaced') from (
    select public.redo_ai_draft('c1c1c1c1-0000-0000-0000-000000000001',
      '[{"op":"add","kind":"task","title":"もう 1 つ"}]') as v) x),
  'open 0',
  '確かめ待ちなら作り直さない（status = open、消した数 0）'
);
-- 19
select is(
  (select count(*)::int from public.merge_request_items i
   join public.merge_requests m on m.id = i.merge_request_id
   where m.branch_id = 'c1c1c1c1-0000-0000-0000-000000000001'),
  3,
  '確かめ待ちの項目はそのまま'
);
reset role;

-- ---------------------------------------------------------------
-- 見本：営業の話の流れ・作成の記録の日時
-- ---------------------------------------------------------------
select pg_temp.login_anon('a1a1a1a1-1111-1111-1111-111111111111');
create temp table sales as select public.create_demo_project('sales') as id;
grant select on sales to authenticated;
reset role;

select pg_temp.login_anon('a2a2a2a2-2222-2222-2222-222222222222');
create temp table pta as select public.create_demo_project('pta') as id;
grant select on pta to authenticated;
reset role;

-- 20
select ok(
  (select bool_and(m.body not like '%事務所%' and m.body like '%おみやげ%')
   from public.messages m join public.branches b on b.id = m.branch_id
   where b.project_id = (select id from sales) and b.title ~ '^[0-9]+/[0-9]+ 社内打ち合わせの議事録$'),
  '営業：議事録に「A 社の新しい事務所」の雑談は無く、拾わない雑談（おみやげ）は残る'
);
-- 21
select ok(
  -- 0036：年をまたいでも合うように、作成日（日本時間）と月日が同じことと、その曜日を見る
  (select extract(isodow from created_at at time zone 'Asia/Tokyo')::int between 1 and 5
   from public.main_items where project_id = (select id from sales) and title ~ '^納期は [0-9]+ 月末で回答する$'),
  '営業：納期をメールで回答した日は平日'
);
-- 22
select is(
  (select to_char(created_at at time zone 'Asia/Tokyo', 'FMMM/FMDD')
   from public.main_items where project_id = (select id from sales) and title ~ '^納期は [0-9]+ 月末で回答する$'),
  (select substring(body from '([0-9]+/[0-9]+) にメールで回答')
   from public.main_items where project_id = (select id from sales) and title ~ '^納期は [0-9]+ 月末で回答する$'),
  '営業：その項目の作成日は回答した日'
);
-- 23
select is(
  (select count(*)::int from public.main_history h join public.main_items i on i.id = h.main_item_id
   where h.project_id in ((select id from sales), (select id from pta)) and h.op = 'add' and h.created_at <> i.created_at),
  0,
  '見本：どの項目も、作成の記録の日時が項目の作成日と同じ'
);
-- 24
select is(
  (select (h.created_at = i.created_at) from public.main_history h join public.main_items i on i.id = h.main_item_id
   where h.project_id = (select id from pta) and i.title = 'もち米 30 kg を米店に注文する' and h.op = 'add'),
  true,
  'PTA：「もち米 30 kg を米店に注文する」の作成の記録は項目の作成日'
);

select * from finish();
rollback;
