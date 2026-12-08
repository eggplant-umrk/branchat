-- migration 20261129000036_demo_sample_dates.sql を打ち消す SQL（戻すときだけ、手で流す。ふだんは流さない）
-- 0036 はデモの見本を作る関数 4 つを作り直しただけなので、その前の定義（見本の関数 3 つは 0035・demo_route_history は 0032 のもの）をそのまま書き戻せば元と同じになる。
-- 表・列・データには触れない（すでに作られているデモもそのまま。戻したあとに新しく入る人の見本の日付だけが、固定の日付に戻る）。
-- 流し方（クラウド）：Supabase のダッシュボードの SQL Editor に貼って流す（全体を begin; と commit; で囲んである。4 つとも一緒に戻すこと）。
-- そのあと migration の記録からも外す：npx supabase migration repair --status reverted 20261129000036 --linked
-- 画面を先に戻す必要は無い（画面は見本の日付に依らない）

begin;

-- ---------------------------------------------------------------
-- 見本：営業チームの商談（0027 と同じ中身で、「0035」と書いた所だけ違う）
-- ---------------------------------------------------------------
create or replace function public.demo_seed_sales(p_project_id uuid, p_uid uuid, p_now timestamptz)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_project_id uuid := p_project_id;
  v_uid uuid := p_uid;
  v_now timestamptz := p_now;
  -- 「金曜までに」の金曜日：3 日後から数えて最初の金曜日（やることの期限と話し合いの言葉をそろえる）
  v_friday date := (current_date + 3) + ((5 - extract(isodow from current_date + 3)::int + 7) % 7);
  -- 保守の料金（保留）の見直し日：4 日後（土日なら次の月曜）
  v_review date := (current_date + 4)
    + case extract(isodow from current_date + 4)::int when 6 then 2 when 7 then 1 else 0 end;
  -- 見積書の期限：保守の料金が決まってから送るので、見直し日の 2 日後（土日なら次の月曜）
  v_quote_due date := (v_review + 2)
    + case extract(isodow from v_review + 2)::int when 6 then 2 when 7 then 1 else 0 end;
  -- 納期をメールで回答した日：6 日前から、土日ならさかのぼって金曜日（項目の作成日も同じ日）
  v_answer_day date := (current_date - 6)
    - case extract(isodow from current_date - 6)::int when 6 then 1 when 7 then 2 else 0 end;
  v_item_discount uuid;
  v_item_deadline uuid;
  v_item_quote uuid;
  v_item_casestudy uuid;
  v_item_maintenance uuid;
  v_item_meeting uuid;
  v_branch_maintenance uuid;
  v_branch_casestudy uuid;
  v_branch_minutes uuid;
  v_last_message uuid;
  v_merge_request uuid;
begin
  -- ---- 決まったこと（決定 3・やること 2・保留 1） ----
  insert into public.main_items (project_id, kind, title, body, created_at, updated_at)
  values (v_project_id, 'decision', 'A 社への値引きは 5% まで',
          '11/20 の社内打ち合わせで決定（営業 佐藤・経理 山本）。これを超えるときは部長に相談する。',
          v_now - interval '8 days', v_now - interval '8 days')
  returning id into v_item_discount;

  insert into public.main_items (project_id, kind, title, body, created_at, updated_at)
  values (v_project_id, 'decision', '納期は 3 月末で回答する',
          'A 社の担当者に ' || to_char(v_answer_day, 'FMMM/FMDD') || ' にメールで回答ずみ。',
          v_now - (current_date - v_answer_day) * interval '1 day',
          v_now - (current_date - v_answer_day) * interval '1 day')
  returning id into v_item_deadline;

  insert into public.main_items (project_id, kind, title, body, assignee_id, due_date, ball_holder_id, created_at, updated_at)
  values (v_project_id, 'task', 'A 社に見積書を送る',
          '値引き 5% を入れた版。保守の料金の決め方が決まってから送る。',
          v_uid, v_quote_due, v_uid,
          v_now - interval '5 days', v_now - interval '5 days')
  returning id into v_item_quote;

  insert into public.main_items (project_id, kind, title, body, due_date, created_at, updated_at)
  values (v_project_id, 'task', '導入事例の資料をそろえる',
          '企画の鈴木さんに依頼ずみ。効果の数字が入った版を金曜までに用意してもらう。',
          v_friday,
          v_now - interval '4 days', v_now - interval '4 days')
  returning id into v_item_casestudy;

  insert into public.main_items (project_id, kind, title, body, next_review_date, created_at, updated_at)
  values (v_project_id, 'pending', '保守の料金は月額か年額か',
          '経理の山本さんの確認待ち。',
          v_review,
          v_now - interval '3 days', v_now - interval '3 days')
  returning id into v_item_maintenance;

  -- 0023 では保留のまま結論が付いていた。結論が出ているので決定にする
  insert into public.main_items (project_id, kind, title, body, created_at, updated_at)
  values (v_project_id, 'decision', '初回の打ち合わせは対面で行う',
          'A 社の希望で、A 社の本社で 12/2 の 14 時から。',
          v_now - interval '7 days', v_now - interval '2 days')
  returning id into v_item_meeting;

  -- ---- 話し合い 1：保守の料金（確かめ待ちの反映のお願いつき） ----
  insert into public.branches (project_id, title, parent_main_item_id, origin, created_by, created_at)
  values (v_project_id, '保守の料金をどうするか', v_item_maintenance, 'chat', v_uid, v_now - interval '2 days')
  returning id into v_branch_maintenance;

  insert into public.messages (branch_id, user_id, body, created_at) values
    (v_branch_maintenance, v_uid, '【営業 田中】A 社から、保守は月額と年額のどちらがあるか聞かれました。',
     v_now - interval '2 days'),
    (v_branch_maintenance, v_uid, '【経理 山本】年額で前払いなら 10% 引きにできます。月額は今の料金表のままです。',
     v_now - interval '2 days' + interval '40 minutes'),
    (v_branch_maintenance, v_uid, '【営業 佐藤】A 社は予算が年度で決まるので、年額のほうが通りやすいと思います。',
     v_now - interval '1 day' - interval '3 hours');
  insert into public.messages (branch_id, user_id, body, created_at)
  values (v_branch_maintenance, v_uid, '【営業 田中】では、年額（前払いで 10% 引き）と月額の両方を見積書に載せて出します。',
          v_now - interval '1 day')
  returning id into v_last_message;

  insert into public.merge_requests (branch_id, status, created_by, created_at)
  values (v_branch_maintenance, 'draft', v_uid, v_now - interval '20 hours')
  returning id into v_merge_request;

  insert into public.merge_request_items (merge_request_id, op, kind, title, body, source_message_ids)
  values (v_merge_request, 'add', 'decision', '保守は年額（前払いで 10% 引き）と月額の 2 つを出す',
          '見積書に両方を載せる（経理 山本さん了承）。', array[v_last_message]);

  insert into public.merge_request_items (merge_request_id, op, target_main_item_id, conclusion, source_message_ids)
  values (v_merge_request, 'close', v_item_maintenance, '年額と月額の両方を見積書に載せる', array[v_last_message]);

  update public.merge_requests set status = 'open', opened_at = v_now - interval '20 hours'
  where id = v_merge_request;
  perform set_config('branchchat.allow_state', 'on', true);
  update public.branches set state = 'merge_pending' where id = v_branch_maintenance;
  perform set_config('branchchat.allow_state', '', true);

  -- ---- 話し合い 2：導入事例 ----
  insert into public.branches (project_id, title, parent_main_item_id, origin, created_by, created_at)
  values (v_project_id, '導入事例の資料、どれを使うか', v_item_casestudy, 'chat', v_uid, v_now - interval '3 days')
  returning id into v_branch_casestudy;

  insert into public.messages (branch_id, user_id, body, created_at) values
    (v_branch_casestudy, v_uid, '【企画 鈴木】製造業の事例が 2 つあります。B 社の事例が A 社にいちばん近いです。',
     v_now - interval '3 days'),
    (v_branch_casestudy, v_uid, '【営業 田中】B 社の事例でお願いします。効果の数字が入った版はありますか？',
     v_now - interval '3 days' + interval '1 hour'),
    (v_branch_casestudy, v_uid,
     '【企画 鈴木】数字入りの版を金曜（' || to_char(v_friday, 'FMMM/FMDD') || '）までに用意します。',
     -- 0035：議事録（1 日前）より後にして、一覧の 1 つ目に来るようにする（元：v_now - interval '2 days' - interval '5 hours'）
     v_now - interval '1 day' + interval '2 hours');

  -- ---- 話し合い 3：議事録（0035：一覧では導入事例の次） ----
  -- 決まったことになる行（引き継ぎ資料・デモ用の環境・料金表の見送り）と、ならない行（雑談・相づち）を混ぜる
  insert into public.branches (project_id, title, origin, created_by, created_at)
  values (v_project_id, '11/27 社内打ち合わせの議事録', 'meeting', v_uid, v_now - interval '1 day')
  returning id into v_branch_minutes;

  insert into public.messages (branch_id, user_id, body, created_at) values
    (v_branch_minutes, v_uid,
     E'【議事録】11/27 社内打ち合わせ（営業 田中・営業 佐藤・企画 鈴木）\n'
     || E'・始める前に、佐藤さんの出張のおみやげ（お菓子）をみんなでいただいた\n'
     || E'・A 社の担当者が 12 月に異動する。後任の方への引き継ぎ資料を、こちらから先に送ることにした（田中）\n'
     || E'・デモ用の環境は企画が用意する。12/4（金）までに（鈴木）\n'
     || E'・料金表の改定は、今回は見送って来月に持ち越し\n'
     || E'・田中「来週から一気に寒くなるそうですね」→ 佐藤「本当に。風邪に気をつけましょう」',
     v_now - interval '1 day');
end;
$$;

revoke execute on function public.demo_seed_sales(uuid, uuid, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------
-- 見本：PTA・自治会・サークルの役員会（0023 と同じ中身で、「0035」と書いた所だけ違う）
-- ---------------------------------------------------------------
create or replace function public.demo_seed_pta(p_project_id uuid, p_uid uuid, p_now timestamptz)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_project_id uuid := p_project_id;
  v_uid uuid := p_uid;
  v_now timestamptz := p_now;
  v_item_handover uuid;
  v_item_roles uuid;
  v_branch_roles uuid;
  v_branch_handover uuid;
  v_branch_minutes uuid;
  v_last_message uuid;
  v_merge_request uuid;
begin
  -- ---- 決まったこと（決定 2・タスク 2・保留 1） ----
  insert into public.main_items (project_id, kind, title, body, created_at, updated_at)
  values (v_project_id, 'decision', 'もちつき大会は 1/16（土）に校庭で行う',
          '11/13 の運営委員会で決定（会長 佐藤・副会長 鈴木）。雨のときは体育館で行う。',
          v_now - interval '15 days', v_now - interval '15 days');

  insert into public.main_items (project_id, kind, title, body, created_at, updated_at)
  values (v_project_id, 'decision', 'PTA 会費は来年度も月 200 円のまま',
          '会計 高橋さんの報告で、繰越金が足りているため（11/13 の運営委員会）。総会で報告する。',
          v_now - interval '15 days', v_now - interval '15 days');

  insert into public.main_items (project_id, kind, title, body, assignee_id, due_date, ball_holder_id, created_at, updated_at)
  values (v_project_id, 'task', 'もち米 30 kg を米店に注文する',
          '去年と同じ駅前の米店。係の割り振りが決まってから、当日の人数に合わせて量を確定する。',
          v_uid, current_date + 3, v_uid,
          v_now - interval '10 days', v_now - interval '10 days');

  insert into public.main_items (project_id, kind, title, body, due_date, created_at, updated_at)
  values (v_project_id, 'task', '来年度への申し送り書をまとめる',
          '書記の伊藤さんが下書き中。去年の申し送りに、今年あった困りごとを書き足す。',
          current_date + 14,
          v_now - interval '8 days', v_now - interval '8 days')
  returning id into v_item_handover;

  insert into public.main_items (project_id, kind, title, body, next_review_date, created_at, updated_at)
  values (v_project_id, 'pending', 'もちつき大会の係をどう割り振るか',
          '各学年の学級委員の意見を聞いてから決める。',
          current_date + 5,
          v_now - interval '6 days', v_now - interval '6 days')
  returning id into v_item_roles;

  -- ---- 話し合い 1：係の割り振り（確かめ待ちの反映のお願いつき） ----
  insert into public.branches (project_id, title, parent_main_item_id, origin, created_by, created_at)
  values (v_project_id, 'もちつき大会の係の割り振り', v_item_roles, 'chat', v_uid, v_now - interval '3 days')
  returning id into v_branch_roles;

  insert into public.messages (branch_id, user_id, body, created_at) values
    (v_branch_roles, v_uid, '【会長 佐藤】もちつき大会の係、今年はどう分けましょうか。去年は希望を取ったら、受付ばかりに人が集まりました。',
     v_now - interval '3 days'),
    (v_branch_roles, v_uid, '【1 年 学級委員 中村】1 年の保護者は初めての方が多くて、もちつきは不安という声が出ています。',
     v_now - interval '3 days' + interval '2 hours'),
    (v_branch_roles, v_uid, '【副会長 鈴木】去年の申し送りに「学年ごとに係を決めておくと早い」と書いてあります。',
     v_now - interval '2 days' - interval '4 hours');
  insert into public.messages (branch_id, user_id, body, created_at)
  values (v_branch_roles, v_uid, '【会長 佐藤】では、1・2 年は受付と片付け、3・4 年は配膳、5・6 年はもちつきにします。',
          v_now - interval '2 days')
  returning id into v_last_message;

  insert into public.merge_requests (branch_id, status, created_by, created_at)
  values (v_branch_roles, 'draft', v_uid, v_now - interval '40 hours')
  returning id into v_merge_request;

  insert into public.merge_request_items (merge_request_id, op, kind, title, body, source_message_ids)
  values (v_merge_request, 'add', 'decision', 'もちつき大会の係は学年ごとに割り振る',
          '1・2 年：受付と片付け、3・4 年：配膳、5・6 年：もちつき。', array[v_last_message]);

  insert into public.merge_request_items (merge_request_id, op, target_main_item_id, conclusion, source_message_ids)
  values (v_merge_request, 'close', v_item_roles, '学年ごとに割り振る', array[v_last_message]);

  update public.merge_requests set status = 'open', opened_at = v_now - interval '40 hours'
  where id = v_merge_request;
  perform set_config('branchchat.allow_state', 'on', true);
  update public.branches set state = 'merge_pending' where id = v_branch_roles;
  perform set_config('branchchat.allow_state', '', true);

  -- ---- 話し合い 2：申し送り書（話し合い中） ----
  insert into public.branches (project_id, title, parent_main_item_id, origin, created_by, created_at)
  values (v_project_id, '申し送り書に何を書き足すか', v_item_handover, 'chat', v_uid, v_now - interval '4 days')
  returning id into v_branch_handover;

  insert into public.messages (branch_id, user_id, body, created_at) values
    (v_branch_handover, v_uid, '【書記 伊藤】申し送り書の下書きを作りました。去年の分に、今年の困りごとを足したいです。',
     v_now - interval '4 days'),
    (v_branch_handover, v_uid, '【会計 高橋】集金の袋が途中で足りなくなったことを書いてください。4 月に多めに買っておくと楽です。',
     v_now - interval '4 days' + interval '3 hours'),
    (v_branch_handover, v_uid, '【副会長 鈴木】ベルマークの集計が負担だという声も、書いておきましょうか？',
     -- 0035：議事録（1 日前）より後にして、一覧の 1 つ目に来るようにする（元：v_now - interval '3 days' - interval '2 hours'）
     v_now - interval '1 day' + interval '2 hours');

  -- ---- 話し合い 3：議事録（0035：一覧では申し送り書の次） ----
  insert into public.branches (project_id, title, origin, created_by, created_at)
  values (v_project_id, '11/27 運営委員会の議事録', 'meeting', v_uid, v_now - interval '1 day')
  returning id into v_branch_minutes;

  insert into public.messages (branch_id, user_id, body, created_at) values
    (v_branch_minutes, v_uid,
     E'【議事録】11/27 運営委員会（会長 佐藤・副会長 鈴木・会計 高橋・書記 伊藤）\n'
     || E'・会計から：今年度の残りは約 8 万円（報告のみ）\n'
     || E'・来年度の夏祭りの予算は、今年と同じ 15 万円で総会に出すことにした（会計 高橋）\n'
     || E'・もちつき大会のテントが足りない件は、自治会から 2 張り借りることにした。会長が 12/10 までに自治会長に頼む\n'
     || E'・卒業式の記念品は、6 年の保護者の意見を聞いてから決める。今日は決めない\n'
     || E'・次回の運営委員会は 12/9（水）19 時から、図書室で',
     v_now - interval '1 day');
end;
$$;

revoke execute on function public.demo_seed_pta(uuid, uuid, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------
-- 見本：AI を何体も並べて開発する人（0032 と同じ中身で、「0035」と書いた所だけ違う）
-- ---------------------------------------------------------------
create or replace function public.demo_seed_dev(p_project_id uuid, p_uid uuid, p_now timestamptz)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_project_id uuid := p_project_id;
  v_uid uuid := p_uid;
  v_now timestamptz := p_now;
  -- 日本時間の今日の日付。発言・項目の時刻はどれも、何日か前の夜 22 時台（日本時間）にする
  v_today date := (v_now at time zone 'Asia/Tokyo')::date;
  -- n 日前の 22:00（日本時間）
  v_night4 timestamptz := ((v_today - 4) + time '22:00') at time zone 'Asia/Tokyo';
  v_night3 timestamptz := ((v_today - 3) + time '22:00') at time zone 'Asia/Tokyo';
  v_night2 timestamptz := ((v_today - 2) + time '22:00') at time zone 'Asia/Tokyo';
  -- 作業の記録の時刻：前の日の 22 時（日本時間）。今より必ず前になる（0035：いちばん新しいのは「次に出す機能」の最後の発言）
  v_log_at timestamptz := ((v_today - 1) + time '22:00') at time zone 'Asia/Tokyo';
  v_item_next uuid;
  v_item_tables uuid;
  v_branch_tables uuid;
  v_branch_next uuid;
  v_branch_log uuid;
  v_last_message uuid;
  v_merge_request uuid;
begin
  -- ---- 決まったこと（決定 2・やること 2・保留 1） ----
  insert into public.main_items (project_id, kind, title, body, created_at, updated_at)
  values (v_project_id, 'decision', 'ログインはメールのマジックリンクにする',
          '11/24 にセッション A（ログイン担当）の案を採用。パスワードは持たない（忘れた人の対応が要らないため）。',
          -- 第8周：話し合い「ログインの方式をどうするか」（22:00〜22:40）を反映した 22:50 に作られた形にする
          v_night4 + interval '50 minutes', v_night4 + interval '50 minutes');

  insert into public.main_items (project_id, kind, title, body, created_at, updated_at)
  values (v_project_id, 'decision', '金額は円の整数で持つ',
          '11/25 にセッション C（DB 担当）と相談して決定。小数は使わない（1 円未満の計算が出ないため）。',
          v_night3, v_night3);

  insert into public.main_items (project_id, kind, title, body, assignee_id, due_date, ball_holder_id, created_at, updated_at)
  values (v_project_id, 'task', '支出の一覧画面を作る',
          'セッション B（一覧画面担当）が作業中。表の名前が決まってから仕上げる。',
          v_uid, current_date + 3, v_uid,
          v_night3 + interval '20 minutes', v_night3 + interval '20 minutes');

  insert into public.main_items (project_id, kind, title, body, due_date, created_at, updated_at)
  values (v_project_id, 'task', '次に出す機能の案を比べる',
          '「予算の通知」と「レシートの読み取り」の手間と効果を、セッション A（ログイン担当）に書き出してもらう。',
          current_date + 7,
          v_night4 + interval '10 minutes', v_night4 + interval '10 minutes')
  returning id into v_item_next;

  insert into public.main_items (project_id, kind, title, body, next_review_date, created_at, updated_at)
  values (v_project_id, 'pending', '表の名前は単数か複数か',
          'セッション B（一覧画面担当）とセッション C（DB 担当）で書き方が食い違っている（expense と expenses）。',
          current_date + 2,
          v_night3 + interval '40 minutes', v_night3 + interval '40 minutes')
  returning id into v_item_tables;

  -- ---- 話し合い 1：表の名前（確かめ待ちの反映のお願いつき） ----
  insert into public.branches (project_id, title, parent_main_item_id, origin, created_by, created_at)
  values (v_project_id, 'DB の表の名前をそろえる', v_item_tables, 'chat', v_uid, v_night2)
  returning id into v_branch_tables;

  -- 第8周：AI のセッションどうしで意見が分かれている（B は単数・C は複数）のを、最初から見せる。裁くのは自分
  insert into public.messages (branch_id, user_id, body, created_at) values
    (v_branch_tables, v_uid, '【セッション B（一覧画面担当）】一覧画面で expense という表を読もうとしたら、無いと言われました。表の名前は単数の expense にしてほしいです。1 行が 1 件の支出なので、そのほうが読みやすいです。',
     v_night2),
    (v_branch_tables, v_uid, '【セッション C（DB 担当）】反対です。Supabase の見本に合わせて、もう複数形の expenses で作りました。categories も複数形です。単数に直すと migration を作り直すことになります。',
     v_night2 + interval '10 minutes'),
    (v_branch_tables, v_uid, '【セッション B（一覧画面担当）】作り直しは 1 本で済みます。単数のほうが型の名前とそろうので、書き間違いが減ります。',
     v_night2 + interval '20 minutes'),
    (v_branch_tables, v_uid, '【セッション A（ログイン担当）】ログインのほうは profiles（複数形）で作っています。どちらに決まっても合わせますが、意見が分かれたままだと手を止めるしかありません。',
     v_night2 + interval '30 minutes');
  insert into public.messages (branch_id, user_id, body, created_at)
  values (v_branch_tables, v_uid, '【自分】表の名前は英語の複数形にそろえます。もう作ってある表が多いからです。型の名前は単数のままでかまいません。セッション B（一覧画面担当）は読み先を expenses に直してください。',
          v_night2 + interval '45 minutes')
  returning id into v_last_message;

  insert into public.merge_requests (branch_id, status, created_by, created_at)
  values (v_branch_tables, 'draft', v_uid, v_night2 + interval '50 minutes')
  returning id into v_merge_request;

  insert into public.merge_request_items (merge_request_id, op, kind, title, body, source_message_ids)
  values (v_merge_request, 'add', 'decision', '表の名前は英語の複数形にそろえる',
          'expenses・categories・profiles。セッション B（一覧画面担当）が一覧画面の読み先を直す。', array[v_last_message]);

  insert into public.merge_request_items (merge_request_id, op, target_main_item_id, conclusion, source_message_ids)
  values (v_merge_request, 'close', v_item_tables, '複数形にそろえる', array[v_last_message]);

  update public.merge_requests set status = 'open', opened_at = v_night2 + interval '50 minutes'
  where id = v_merge_request;
  perform set_config('branchchat.allow_state', 'on', true);
  update public.branches set state = 'merge_pending' where id = v_branch_tables;
  perform set_config('branchchat.allow_state', '', true);

  -- ---- 話し合い 2：次に出す機能（話し合い中） ----
  -- 試してくれた人の声を知っているのは人（自分）なので、作業中の AI ではなく「自分」の発言にする
  insert into public.branches (project_id, title, parent_main_item_id, origin, created_by, created_at)
  values (v_project_id, '次に出す機能をどれにするか', v_item_next, 'chat', v_uid, v_night4 + interval '15 minutes')
  returning id into v_branch_next;

  insert into public.messages (branch_id, user_id, body, created_at) values
    (v_branch_next, v_uid, '【自分】次に出す機能、「予算の通知」と「レシートの読み取り」のどちらがいいか意見をください。',
     v_night4 + interval '15 minutes'),
    (v_branch_next, v_uid, '【セッション A（ログイン担当）】予算の通知は今の表だけで作れます。2 日ほどです。レシートの読み取りは外の API が要り、使うたびに費用がかかります。',
     v_night4 + interval '30 minutes'),
    (v_branch_next, v_uid, '【自分】試してくれた人の声では、レシートのほうが多かったです。ただ、費用の見積もりはまだです。',
     -- 0035：作業の記録（前の日の 22:00）より後にして、一覧の 1 つ目に来るようにする（元：v_night3 + interval '50 minutes'）
     v_log_at + interval '30 minutes');

  -- ---- 話し合い 3：作業の記録（0035：一覧では次に出す機能の次） ----
  -- 1 行に 1 つの発言。道具の決定（Playwright）と作業（最初の 1 本）は別の発言・別の行に分ける
  insert into public.branches (project_id, title, origin, created_by, created_at)
  values (v_project_id, '11/27 夜の作業の記録', 'meeting', v_uid, v_log_at - interval '5 minutes')
  returning id into v_branch_log;

  insert into public.messages (branch_id, user_id, body, created_at) values
    (v_branch_log, v_uid,
     E'【作業の記録】11/27 夜 22 時（セッション A（ログイン担当）・セッション B（一覧画面担当）・セッション C（DB 担当）・自分）\n'
     || E'・セッション C（DB 担当）：expenses の表に created_at の列を足しました（作業の報告のみ）\n'
     || E'・自分：ログインしたあとの最初の画面は「今月の支出」にします\n'
     || E'・自分：ブラウザで動かすテストは Playwright で書くことにします\n'
     || E'・セッション B（一覧画面担当）：最初のテストを 1 本、11/30 までに書きます\n'
     || E'・セッション A（ログイン担当）：マジックリンクのメールの文面は日本語だけでよいですか？\n'
     || E'・自分：日本語だけでよいです\n'
     || E'・自分：CSV の書き出しは、使う人から声が出るまで作りません。今は保留にします',
     v_log_at);
end;
$$;

revoke execute on function public.demo_seed_dev(uuid, uuid, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------
-- 見本：場面ごとに、反映ずみの話し合いからの記録にする（0032 の定義のまま）
-- ---------------------------------------------------------------
create or replace function public.demo_route_history(p_project_id uuid, p_uid uuid, p_scene text)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_items uuid[];
  v_at timestamptz;
begin
  if p_scene = 'pta' then
    select array_agg(mi.id), min(mi.created_at) into v_items, v_at
    from public.main_items mi
    where mi.project_id = p_project_id
      and mi.title in ('もちつき大会は 1/16（土）に校庭で行う', 'PTA 会費は来年度も月 200 円のまま');

    perform public.demo_merged_discussion(
      p_project_id, p_uid, '11/13 運営委員会で決まったこと',
      array[
        '【会長 佐藤】11/13 の運営委員会で決まったことを、ここにまとめます。もちつき大会は 1/16（土）に校庭で行います。雨のときは体育館です。',
        '【副会長 鈴木】校庭と体育館の両方を、学校に押さえてもらいました。',
        '【会計 高橋】繰越金が足りているので、来年度の会費は月 200 円のままで大丈夫です。総会で報告します。',
        '【会長 佐藤】では、この 2 つを決まったことに載せてもらうよう、反映のお願いを出してください。'
      ],
      v_at - interval '2 hours', interval '20 minutes', v_items
    );

  elsif p_scene = 'dev' then
    select array_agg(mi.id), min(mi.created_at) into v_items, v_at
    from public.main_items mi
    where mi.project_id = p_project_id and mi.title = 'ログインはメールのマジックリンクにする';

    -- AI のセッション A・B・C の意見が分かれているのを、自分が裁いて反映した話し合い
    perform public.demo_merged_discussion(
      p_project_id, p_uid, 'ログインの方式をどうするか',
      array[
        '【自分】ログインの方式を決めたいです。それぞれの案をください。',
        '【セッション A（ログイン担当）】メールのマジックリンクを勧めます。パスワードを持たないので、忘れた人の対応が要りません。',
        '【セッション B（一覧画面担当）】反対です。毎回メールを開く手間があり、毎日つける家計簿には向きません。Google でのログインのほうが早いです。',
        '【セッション C（DB 担当）】Google でのログインは外の設定が増えます。パスワード方式なら、表を 1 つ足すだけで済みます。',
        '【セッション A（ログイン担当）】パスワード方式でも、忘れた人のための再設定の画面とメールが結局要ります。',
        '【自分】マジックリンクにします。使うのは自分と家族だけで、パスワードを忘れたときの手間を無くしたいからです。Google でのログインは、使う人が増えたら考えます。'
      ],
      -- 項目の作成（22:50）の前の 22:00 から 8 分おき。反映のお願いは 22:45、反映は 22:50（どれも夜 22 時台）
      v_at - interval '50 minutes', interval '8 minutes', v_items
    );

  else
    select array_agg(mi.id), min(mi.created_at) into v_items, v_at
    from public.main_items mi
    where mi.project_id = p_project_id and mi.title = 'A 社への値引きは 5% まで';

    perform public.demo_merged_discussion(
      p_project_id, p_uid, 'A 社への値引きをどこまで認めるか',
      array[
        '【営業 佐藤】A 社から、値引きはどこまでできるか聞かれています。',
        '【経理 山本】5% までなら利益が残ります。それを超えると赤字に近くなります。',
        '【営業 佐藤】11/20 の社内打ち合わせのとおり、5% までにします。超えるときは部長に相談します。'
      ],
      v_at - interval '3 hours', interval '40 minutes', v_items
    );
  end if;
end;
$$;

revoke execute on function public.demo_route_history(uuid, uuid, text) from public, anon, authenticated;

commit;
