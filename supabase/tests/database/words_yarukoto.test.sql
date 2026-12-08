-- 言葉の言い換え（タスク→やること・ボール→番）にあわせた見本の直しのテスト（pgTAP）。migration 20261128000026_words_yarukoto
-- 人：w1（匿名。営業）、w2（匿名。開発者）

begin;
create extension if not exists pgtap with schema extensions;

select plan(10);

insert into auth.users (id, email, raw_user_meta_data, aud, role, is_anonymous)
values
  ('a1a1a1a1-1111-1111-1111-111111111111', null, '{}', 'authenticated', 'authenticated', true),
  ('a2a2a2a2-2222-2222-2222-222222222222', null, '{}', 'authenticated', 'authenticated', true);

create or replace function pg_temp.login(p_user uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           json_build_object('sub', p_user, 'role', 'authenticated', 'is_anonymous', true)::text, true);
$$;

-- 使い方の案内の歩み 1 が指す話し合い（BranchPanel.tsx と同じ選び方）
create or replace function pg_temp.sample_branch(p_project uuid) returns public.branches language sql as $$
  select b.* from public.branches b
  where b.project_id = p_project and b.state = 'discussing'
  order by coalesce(b.last_message_at, b.created_at) desc
  limit 1;
$$;

select pg_temp.login('a1a1a1a1-1111-1111-1111-111111111111');
create temp table sales as select public.create_demo_project('sales') as id;
grant select on sales to authenticated;
reset role;

select pg_temp.login('a2a2a2a2-2222-2222-2222-222222222222');
create temp table dev as select public.create_demo_project('dev') as id;
grant select on dev to authenticated;
reset role;

-- ---------------------------------------------------------------
-- 営業：見積書の期限は、保守の料金の見直し日より後
-- ---------------------------------------------------------------
-- 1
select ok(
  (select due_date from public.main_items where project_id = (select id from sales) and title = 'A 社に見積書を送る')
  > (select next_review_date from public.main_items where project_id = (select id from sales) and title = '保守の料金は月額か年額か'),
  '営業：「A 社に見積書を送る」の期限は、「保守の料金は月額か年額か」の見直し日より後'
);
-- 2
select ok(
  (select extract(isodow from due_date)::int between 1 and 5
   from public.main_items where project_id = (select id from sales) and title = 'A 社に見積書を送る')
  and (select extract(isodow from next_review_date)::int between 1 and 5
       from public.main_items where project_id = (select id from sales) and title = '保守の料金は月額か年額か'),
  '営業：見積書の期限と見直し日は平日'
);
-- 3
select ok(
  (select next_review_date > current_date
   from public.main_items where project_id = (select id from sales) and title = '保守の料金は月額か年額か'),
  '営業：見直し日はまだ先'
);
-- 4
select is(
  (select kind::text || ':' || coalesce(ball_holder_id::text, '') from public.main_items
   where project_id = (select id from sales) and title = 'A 社に見積書を送る'),
  'task:a1a1a1a1-1111-1111-1111-111111111111',
  '営業：見積書は「やること」（DB の値は task のまま）で、番の人は本人'
);

-- ---------------------------------------------------------------
-- 開発者：発言・項目・反映のお願いの時刻は夜 22 時台（日本時間）
-- ---------------------------------------------------------------
-- 5
select is(
  (select count(*)::int from public.messages m join public.branches b on b.id = m.branch_id
   where b.project_id = (select id from dev)
     and extract(hour from m.created_at at time zone 'Asia/Tokyo')::int <> 22),
  0,
  '開発者：どの発言も夜 22 時台（日本時間）'
);
-- 6
select is(
  (select count(*)::int from public.main_items
   where project_id = (select id from dev)
     and extract(hour from created_at at time zone 'Asia/Tokyo')::int <> 22),
  0,
  '開発者：どの項目も夜 22 時台（日本時間）に作られている'
);
-- 7
select is(
  (select count(*)::int from public.merge_requests r join public.branches b on b.id = r.branch_id
   where b.project_id = (select id from dev)
     and (extract(hour from r.created_at at time zone 'Asia/Tokyo')::int <> 22
          or extract(hour from r.opened_at at time zone 'Asia/Tokyo')::int <> 22)),
  0,
  '開発者：反映のお願いも夜 22 時台（日本時間）'
);
-- 8
select ok(
  (select bool_and(m.created_at < now()) from public.messages m join public.branches b on b.id = m.branch_id
   where b.project_id = (select id from dev)),
  '開発者：どの発言も今より前'
);
-- 9
select ok(
  not exists (
    select 1 from public.messages m join public.branches b on b.id = m.branch_id
    join public.main_items i on i.id = b.parent_main_item_id
    where b.project_id = (select id from dev) and (b.created_at < i.created_at or m.created_at < b.created_at)
  ),
  '開発者：話し合いはもとの項目より後に始まり、発言は話し合いより後'
);
-- 10
select is((pg_temp.sample_branch((select id from dev))).title, '次に出す機能をどれにするか', '開発者：一覧の 1 つ目は会話の話し合い（0035）');

select * from finish();
rollback;
