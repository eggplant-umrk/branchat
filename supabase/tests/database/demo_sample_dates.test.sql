-- デモの見本の日付のテスト（pgTAP）。migration 20261129000036_demo_sample_dates
-- 見本の関数を、入った日（p_now）を変えて直接呼ぶ。年またぎ・月末・土日・日本時間の 0 時台（UTC では前の日）を含む。
-- 入った日：2026-11-30（月）・2026-12-31（木）・2027-01-15（金）・2027-01-16（土）・2027-01-17（日）・2027-02-01（月）

begin;
create extension if not exists pgtap with schema extensions;

select plan(22);

insert into auth.users (id, email, raw_user_meta_data, aud, role, is_anonymous)
values ('e1e1e1e1-3636-3636-3636-363636363636', null, '{}', 'authenticated', 'authenticated', true);

-- 見本の関数は create_demo_project の中からだけ呼ばれる。auth.uid() だけ合わせる（ロールは変えない）
select set_config('request.jwt.claims',
  json_build_object('sub', 'e1e1e1e1-3636-3636-3636-363636363636', 'role', 'authenticated', 'is_anonymous', true)::text, true);

-- scene・入った時刻・日本時間の入った日・プロジェクト
create temp table demos (scene text, at timestamptz, today date, id uuid);

do $$
declare
  v_at timestamptz;
  v_scene text;
  v_id uuid;
  v_uid uuid := 'e1e1e1e1-3636-3636-3636-363636363636';
begin
  foreach v_at in array array[
    timestamptz '2026-11-30 12:00+09', timestamptz '2026-12-31 23:30+09', timestamptz '2027-01-15 00:30+09',
    timestamptz '2027-01-16 09:00+09', timestamptz '2027-01-17 08:59+09', timestamptz '2027-02-01 18:00+09'
  ] loop
    foreach v_scene in array array['sales', 'pta', 'dev'] loop
      insert into public.projects (name, created_by, is_demo, demo_scene)
      values ('日付のテスト', v_uid, true, v_scene)
      returning id into v_id;
      execute format('select public.demo_seed_%s($1, $2, $3)', v_scene) using v_id, v_uid, v_at;
      perform public.demo_route_history(v_id, v_uid, v_scene);
      insert into demos values (v_scene, v_at, (v_at at time zone 'Asia/Tokyo')::date, v_id);
    end loop;
  end loop;
end;
$$;

-- 見本の文（題名・本文・発言）と、その行の時刻（反映のお願いの項目には時刻が無い）
create temp table texts as
  select d.*, i.title as txt, i.created_at as row_at, 'item' as src from demos d join public.main_items i on i.project_id = d.id
  union all
  select d.*, i.body, i.created_at, 'item' from demos d join public.main_items i on i.project_id = d.id
  union all
  select d.*, b.title, b.created_at, 'branch' from demos d join public.branches b on b.project_id = d.id
  union all
  select d.*, m.body, m.created_at, 'message' from demos d join public.branches b on b.project_id = d.id join public.messages m on m.branch_id = b.id
  union all
  select d.*, x.txt, null::timestamptz, 'request'
  from demos d join public.branches b on b.project_id = d.id
  join public.merge_requests r on r.branch_id = b.id
  join public.merge_request_items mi on mi.merge_request_id = r.id
  cross join lateral (values (mi.title), (mi.body), (mi.conclusion)) x(txt);

-- 文の中の日付。年は、入った日にいちばん近い年とみなす
-- kind：期限・予定（まで・の 14 時・に校庭で・19 時）なら future、決まったこと・記録なら past、どちらでもなければ null
create temp table dates as
  select t.scene, t.at, t.today, t.id, t.src, t.txt, t.row_at, hit[3] as dow, near.day,
    case
      when hit[4] ~ '^ ?(までに|）?までに|の 14 時から|に校庭で|19 時から)' then 'future'
      when hit[4] ~ '^ ?(の社内打ち合わせ|社内打ち合わせ|の運営委員会|運営委員会|夜|にメールで回答ずみ|にセッション)' then 'past'
    end as kind
  from texts t
  cross join lateral regexp_matches(t.txt, '([0-9]{1,2})/([0-9]{1,2})(?:（([月火水木金土日])）)?([^0-9/]{0,3}[^/\n]{0,12})', 'g') hit
  cross join lateral (
    select make_date(y, hit[1]::int, hit[2]::int) as day
    from generate_series(extract(year from t.today)::int - 1, extract(year from t.today)::int + 1) y
    order by abs(make_date(y, hit[1]::int, hit[2]::int) - t.today)
    limit 1
  ) near;

create or replace function pg_temp.weekday(p date) returns text language sql as $$
  select substr('月火水木金土日', extract(isodow from p)::int, 1);
$$;

-- ---------------------------------------------------------------
-- (a) 期限・見直し日（lib/stale.ts と同じ：未完了で、日本時間の今日より前なら「過ぎた」）
-- ---------------------------------------------------------------
-- 1
select is(
  (select count(*)::int from demos d join public.main_items i on i.project_id = d.id
   where i.status = 'open' and coalesce(i.due_date, i.next_review_date) is not null),
  6 * 9, 'どの場面・どの日も、期限か見直し日のある項目は 3 つずつ'
);
-- 2
select is(
  (select count(*)::int from demos d join public.main_items i on i.project_id = d.id
   where i.due_date < d.today + 1 or i.next_review_date < d.today + 1),
  0, '期限・見直し日は、どれも入った日（日本時間）の 1 日以上あと'
);
-- 3
select is(
  (select count(*)::int from demos d join public.main_items i on i.project_id = d.id
   where least(i.due_date, i.next_review_date) < ((d.at + interval '24 hours') at time zone 'Asia/Tokyo')::date),
  0, '入ってから 24 時間たっても（日本時間の次の日になっても）、過ぎた期限・見直し日は出ない'
);

-- ---------------------------------------------------------------
-- (b)(c)(d) 文の中の日付
-- ---------------------------------------------------------------
-- 4
select is((select count(*)::int from dates where kind is null), 0, '文の中の日付は、どれも「これから」か「決まったこと・記録」のどちらか');
-- 5
select is(
  (select string_agg(x.scene || ':' || x.kind || ':' || x.n, ',' order by x.scene, x.kind)
   from (select scene, kind, count(*)::int / 6 as n from dates group by scene, kind having count(*) % 6 = 0) x),
  'dev:future:1,dev:past:5,pta:future:5,pta:past:8,sales:future:3,sales:past:6',
  '場面ごとの日付の数（反映のお願いの項目への写しを含む）。どの日に入っても同じ'
);
-- 6
select is((select count(*)::int from dates where kind = 'future' and day < today + 3), 0, '期限・予定の日付は、入った日の 3 日以上あと');
-- 7
select is((select count(*)::int from dates where kind = 'past' and day >= today), 0, '決まったこと・記録の日付は、入った日より前');
-- 8
select is(
  (select count(*)::int from dates where kind = 'past' and src <> 'request' and day > (row_at at time zone 'Asia/Tokyo')::date),
  0, '決まったこと・記録の日付は、その項目・話し合い・発言の時刻より後にならない'
);
-- 9
select is(
  (select count(*)::int from dates where kind = 'past' and src <> 'request' and (row_at at time zone 'Asia/Tokyo')::date - day > 3),
  0, '決まったこと・記録の日付は、その時刻から離れすぎない（3 日まで）'
);
-- 10
select is((select count(*)::int from dates where dow is not null and dow <> pg_temp.weekday(day)), 0, '文の中の曜日は、どれも日付と合っている');
-- 11
select is(
  (select string_agg(distinct scene || ':' || dow, ',' order by scene || ':' || dow) from dates where dow is not null),
  'pta:土,pta:水,sales:金', '曜日は、もちつき大会＝土・次回の運営委員会＝水・営業の期限＝金'
);
-- 12
select is(
  (select count(*)::int from dates
   where kind = 'past' and scene in ('sales', 'pta') and extract(isodow from day) > 5),
  0, '会議と回答の日は、どれも平日（営業・PTA）'
);

-- ---------------------------------------------------------------
-- 文どうし・列とのつじつま
-- ---------------------------------------------------------------
-- 13
select is(
  (select count(*)::int from dates t join public.main_items i on i.project_id = t.id and i.title = '導入事例の資料をそろえる'
   where t.scene = 'sales' and t.txt ~ 'までに用意します|までに（鈴木）' and t.kind = 'future' and t.day = i.due_date),
  12, '営業：発言の「金曜までに」と議事録の期限は、導入事例の資料の期限の欄と同じ日'
);
-- 14
select is(
  (select count(*)::int from demos d
   where (select count(distinct t.day) from dates t where t.id = d.id and t.txt ~ '議事録' and t.kind = 'past')
       + (select count(distinct t.day) from dates t where t.id = d.id and t.txt ~ '作業の記録' and t.kind = 'past') <> 1),
  0, '議事録・作業の記録は、題名と本文の日付が同じ'
);
-- 15
select is(
  (select count(*)::int from dates t where t.scene = 'dev' and t.kind = 'past' and t.src <> 'request'
     and t.day <> (t.row_at at time zone 'Asia/Tokyo')::date),
  0, '開発者：日付は、その話し合い・項目・発言の日（日本時間）と同じ'
);
-- 16
select is(
  (select count(*)::int from demos d where d.scene = 'sales'
   and (select count(distinct t.day) from dates t where t.id = d.id and t.txt ~ '^([0-9]+/[0-9]+ の社内|【営業 佐藤】[0-9]+/)') <> 1),
  0, '営業：値引きを決めた打ち合わせの日は、項目と話し合いで同じ'
);
-- 17
select is(
  (select count(*)::int from demos d where d.scene = 'pta' and (
     (select count(distinct t.day) from dates t where t.id = d.id and t.txt ~ '[0-9] の運営委員会|決まったこと$' and t.kind = 'past') <> 1
     or (select count(distinct t.day) from dates t where t.id = d.id and t.txt ~ 'もちつき大会は [0-9]' and t.kind = 'future') <> 1)),
  0, 'PTA：もちつき大会の日と、決めた運営委員会の日は、項目・話し合い・反映のお願いで同じ'
);
-- 18
select is(
  (select string_agg(x.n::text, ',') from (
     select count(*) as n from demos d left join public.main_items i on i.project_id = d.id and i.title like 'もちつき大会は %に校庭で行う'
     where d.scene = 'pta' group by d.id) x),
  '1,1,1,1,1,1', 'PTA：「もちつき大会は %に校庭で行う」に当たるのは、プロジェクトごとに 1 件'
);
-- 19
select is(
  (select string_agg(x.scene || ':' || x.n, ',' order by x.scene) from (
     select d.scene, count(*)::int as n
     from demos d join public.main_history h on h.project_id = d.id
     join public.merge_requests r on r.id = h.merge_request_id
     where h.op = 'add' and not h.manual and r.status = 'merged'
     group by d.scene) x),
  'dev:6,pta:12,sales:6', '反映の記録が付くのは、前と同じ項目（営業 1・PTA 2・開発者 1）'
);
-- 20
select is(
  (select string_agg(distinct d.today || ' ' || substring(t.txt from '納期は ([0-9]+) 月末') || '月末 '
     || (select substring(m.body from '担当者が ([0-9]+) 月に異動')
         from public.messages m join public.branches b on b.id = m.branch_id
         where b.project_id = d.id and m.body like '【議事録】%') || '月に異動', ',')
   from demos d join texts t on t.id = d.id
   where d.scene = 'sales' and t.src = 'item' and t.txt like '納期は %'),
  '2026-11-30 3月末 12月に異動,2026-12-31 4月末 1月に異動,2027-01-15 5月末 2月に異動,'
  || '2027-01-16 5月末 2月に異動,2027-01-17 5月末 2月に異動,2027-02-01 6月末 2月に異動',
  '営業：納期の月末と異動の月も、入った日から数える（過ぎた月にならない）'
);

-- ---------------------------------------------------------------
-- (e) 並び・数・状態は今までと同じ
-- ---------------------------------------------------------------
-- 21
select is(
  (select count(distinct x.list) || '｜' || string_agg(distinct x.scene || '＝' || x.list, '｜' order by x.scene || '＝' || x.list)
   from (
     select d.scene, d.at, string_agg(regexp_replace(b.title, '^[0-9]+/[0-9]+ ', '○/○ ') || '：' || b.state::text
       || (select count(*) from public.messages m where m.branch_id = b.id), '、'
         -- 画面と同じ：話し合い中 → 反映のお願い中 → 反映ずみ、中は新しく動いた順
         order by array_position(array['discussing', 'merge_pending', 'merged'], b.state::text), b.last_message_at desc) as list
     from demos d join public.branches b on b.project_id = d.id
     group by d.scene, d.at) x),
  '3｜dev＝次に出す機能をどれにするか：discussing3、○/○ 夜の作業の記録：discussing1、DB の表の名前をそろえる：merge_pending5、ログインの方式をどうするか：merged6'
  || '｜pta＝申し送り書に何を書き足すか：discussing3、○/○ 運営委員会の議事録：discussing1、もちつき大会の係の割り振り：merge_pending4、○/○ 運営委員会で決まったこと：merged4'
  || '｜sales＝導入事例の資料、どれを使うか：discussing3、○/○ 社内打ち合わせの議事録：discussing1、保守の料金をどうするか：merge_pending4、A 社への値引きをどこまで認めるか：merged3',
  '話し合いの並び・状態・発言の数は、どの日に入っても今までと同じ'
);
-- 22
select is(
  (select string_agg(x.scene || ':' || x.kind || ':' || x.n, ',' order by x.scene, x.kind)
   from (select d.scene, i.kind::text as kind, count(*) as n from demos d join public.main_items i on i.project_id = d.id
         where i.status = 'open' group by d.scene, i.kind) x),
  'dev:decision:12,dev:pending:6,dev:task:12,pta:decision:12,pta:pending:6,pta:task:12,sales:decision:18,sales:pending:6,sales:task:12',
  '決まったことの種類・数・状態は、どの日に入っても今までと同じ'
);

select * from finish();
rollback;
