-- branchchat：場面ごとの見本が入ったデモ（担当 S3）
-- 最初の画面の「こんな場面で」のカードから、その場面の見本でデモに入れるようにする。
--   sales：営業チームの商談（今までの見本。0019 と同じ中身）
--   pta  ：PTA・自治会・サークルの役員会
--   dev  ：AI を何体も並べて開発する人
--
-- 1. projects.demo_scene：デモのプロジェクトがどの場面の見本か。ふつうのプロジェクトは null。
--    画面からは入れられない・変えられない（0019・0022 の列の権限に入れない）
-- 2. create_demo_project(p_scene text default null)：場面の引数を足す（引数なしの古い形は消す。
--    残すと「引数なしで呼ぶ」がどちらの形か決まらなくなるため）
--    - 知らない値は sales
--    - null（場面を言わない：「デモで入る」「入り直す」）：持っていればそれを開く。無ければ sales で作る
--    - 場面を言ったとき：持っているデモが同じ場面ならそれを開く。違う場面なら、その人の古いデモを消して作り直す
--      （消すのは、本人が作った is_demo = true のプロジェクトだけ。1 人 1 つの決まりはそのまま）
--    - 匿名だけ・1 人 1 つ・24 時間の掃除は 0019 のまま
-- 3. 見本の中身は場面ごとの関数（demo_seed_*）に分ける。画面からは呼べない（create_demo_project の中からだけ）
--
-- どの場面も、使い方の案内（ツアー）の歩み 1 が指す「見本の話し合い」（話し合い中のうち、いちばん新しく動いたもの）が、
-- 議事録・作業の記録を貼った話し合いになるようにしている（AI が決定・タスク・保留を拾いやすい）。

-- ---------------------------------------------------------------
-- 列：デモの場面
-- ---------------------------------------------------------------
alter table public.projects add column demo_scene text
  check (demo_scene is null or demo_scene in ('sales', 'pta', 'dev'));

-- 0019 より前に作られたデモ（場面の印が無い）は営業の見本
update public.projects set demo_scene = 'sales' where is_demo and demo_scene is null;

-- ---------------------------------------------------------------
-- 見本：営業チームの商談（0019 の中身をそのまま移したもの）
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
  -- ---- 決まったこと ----
  insert into public.main_items (project_id, kind, title, body, created_at, updated_at)
  values (v_project_id, 'decision', 'A 社への値引きは 5% まで',
          '11/20 の社内打ち合わせで決定（営業 佐藤・経理 山本）。これを超えるときは部長に相談する。',
          v_now - interval '8 days', v_now - interval '8 days')
  returning id into v_item_discount;

  insert into public.main_items (project_id, kind, title, body, created_at, updated_at)
  values (v_project_id, 'decision', '納期は 3 月末で回答する',
          'A 社の担当者に 11/22 にメールで回答ずみ。',
          v_now - interval '6 days', v_now - interval '6 days')
  returning id into v_item_deadline;

  insert into public.main_items (project_id, kind, title, body, assignee_id, due_date, ball_holder_id, created_at, updated_at)
  values (v_project_id, 'task', 'A 社に見積書を送る',
          '値引き 5% を入れた版。保守の料金の決め方が決まってから送る。',
          v_uid, current_date + 3, v_uid,
          v_now - interval '5 days', v_now - interval '5 days')
  returning id into v_item_quote;

  insert into public.main_items (project_id, kind, title, body, due_date, created_at, updated_at)
  values (v_project_id, 'task', '導入事例の資料をそろえる',
          '企画の鈴木さんに依頼ずみ。',
          current_date + 7,
          v_now - interval '4 days', v_now - interval '4 days')
  returning id into v_item_casestudy;

  insert into public.main_items (project_id, kind, title, body, next_review_date, created_at, updated_at)
  values (v_project_id, 'pending', '保守の料金は月額か年額か',
          '経理の山本さんの確認待ち。',
          current_date + 5,
          v_now - interval '3 days', v_now - interval '3 days')
  returning id into v_item_maintenance;

  insert into public.main_items (project_id, kind, title, body, status, conclusion, created_at, updated_at)
  values (v_project_id, 'pending', '初回の打ち合わせはオンラインか対面か',
          'A 社の希望を聞いてから決める。',
          'done', '対面で行う（A 社の本社、12/2 の 14 時から）',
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
    (v_branch_casestudy, v_uid, '【企画 鈴木】数字入りの版を金曜までに用意します。',
     v_now - interval '2 days' - interval '5 hours');

  -- ---- 話し合い 3：議事録（ツアーの歩み 1 が指す。いちばん新しく動いた話し合い） ----
  insert into public.branches (project_id, title, origin, created_by, created_at)
  values (v_project_id, '11/27 社内打ち合わせの議事録', 'meeting', v_uid, v_now - interval '1 day')
  returning id into v_branch_minutes;

  insert into public.messages (branch_id, user_id, body, created_at) values
    (v_branch_minutes, v_uid,
     E'【議事録】11/27 社内打ち合わせ（営業 田中・営業 佐藤・企画 鈴木）\n'
     || E'・A 社の担当者が 12 月に異動する。後任の方への引き継ぎ資料を、こちらから先に送ることにした（田中）\n'
     || E'・デモ用の環境は企画が用意する。12/5 までに（鈴木）\n'
     || E'・料金表の改定は、今回は見送って来月に持ち越し\n'
     || E'・次回の打ち合わせは 12/4',
     v_now - interval '1 day');
end;
$$;

-- ---------------------------------------------------------------
-- 見本：PTA・自治会・サークルの役員会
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
     v_now - interval '3 days' - interval '2 hours');

  -- ---- 話し合い 3：議事録（ツアーの歩み 1 が指す。いちばん新しく動いた話し合い） ----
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

-- ---------------------------------------------------------------
-- 見本：AI を何体も並べて開発する人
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
  v_item_next uuid;
  v_item_tables uuid;
  v_branch_tables uuid;
  v_branch_next uuid;
  v_branch_log uuid;
  v_last_message uuid;
  v_merge_request uuid;
begin
  -- ---- 決まったこと（決定 2・タスク 2・保留 1） ----
  insert into public.main_items (project_id, kind, title, body, created_at, updated_at)
  values (v_project_id, 'decision', 'ログインはメールのマジックリンクにする',
          '11/24 にセッション A の案を採用。パスワードは持たない（忘れた人の対応が要らないため）。',
          v_now - interval '4 days', v_now - interval '4 days');

  insert into public.main_items (project_id, kind, title, body, created_at, updated_at)
  values (v_project_id, 'decision', '金額は円の整数で持つ',
          '11/25 にセッション C と相談して決定。小数は使わない（1 円未満の計算が出ないため）。',
          v_now - interval '3 days', v_now - interval '3 days');

  insert into public.main_items (project_id, kind, title, body, assignee_id, due_date, ball_holder_id, created_at, updated_at)
  values (v_project_id, 'task', '支出の一覧画面を作る',
          'セッション B が作業中。表の名前が決まってから仕上げる。',
          v_uid, current_date + 3, v_uid,
          v_now - interval '3 days', v_now - interval '3 days');

  insert into public.main_items (project_id, kind, title, body, due_date, created_at, updated_at)
  values (v_project_id, 'task', '次に出す機能の案を比べる',
          '「予算の通知」と「レシートの読み取り」の手間と効果を、セッション A に書き出してもらう。',
          current_date + 7,
          v_now - interval '3 days', v_now - interval '3 days')
  returning id into v_item_next;

  insert into public.main_items (project_id, kind, title, body, next_review_date, created_at, updated_at)
  values (v_project_id, 'pending', '表の名前は単数か複数か',
          'セッション B と C で書き方が食い違っている（expense と expenses）。',
          current_date + 2,
          v_now - interval '2 days', v_now - interval '2 days')
  returning id into v_item_tables;

  -- ---- 話し合い 1：表の名前（確かめ待ちの反映のお願いつき） ----
  insert into public.branches (project_id, title, parent_main_item_id, origin, created_by, created_at)
  values (v_project_id, 'DB の表の名前をそろえる', v_item_tables, 'chat', v_uid, v_now - interval '2 days')
  returning id into v_branch_tables;

  insert into public.messages (branch_id, user_id, body, created_at) values
    (v_branch_tables, v_uid, '【セッション B】一覧画面で expense という表を読もうとしたら、無いと言われました。セッション C は expenses で作っていますか？',
     v_now - interval '2 days'),
    (v_branch_tables, v_uid, '【セッション C】はい、Supabase の見本に合わせて複数形で作りました。categories も複数形です。',
     v_now - interval '2 days' + interval '10 minutes'),
    (v_branch_tables, v_uid, '【セッション A】ログインのほうも profiles（複数形）なので、複数形にそろえるのがよさそうです。',
     v_now - interval '2 days' + interval '30 minutes');
  insert into public.messages (branch_id, user_id, body, created_at)
  values (v_branch_tables, v_uid, '【自分】では、表の名前は英語の複数形にそろえます。セッション B は読み先を expenses に直してください。',
          v_now - interval '1 day' - interval '6 hours')
  returning id into v_last_message;

  insert into public.merge_requests (branch_id, status, created_by, created_at)
  values (v_branch_tables, 'draft', v_uid, v_now - interval '29 hours')
  returning id into v_merge_request;

  insert into public.merge_request_items (merge_request_id, op, kind, title, body, source_message_ids)
  values (v_merge_request, 'add', 'decision', '表の名前は英語の複数形にそろえる',
          'expenses・categories・profiles。セッション B が一覧画面の読み先を直す。', array[v_last_message]);

  insert into public.merge_request_items (merge_request_id, op, target_main_item_id, conclusion, source_message_ids)
  values (v_merge_request, 'close', v_item_tables, '複数形にそろえる', array[v_last_message]);

  update public.merge_requests set status = 'open', opened_at = v_now - interval '29 hours'
  where id = v_merge_request;
  perform set_config('branchchat.allow_state', 'on', true);
  update public.branches set state = 'merge_pending' where id = v_branch_tables;
  perform set_config('branchchat.allow_state', '', true);

  -- ---- 話し合い 2：次に出す機能（話し合い中） ----
  insert into public.branches (project_id, title, parent_main_item_id, origin, created_by, created_at)
  values (v_project_id, '次に出す機能をどれにするか', v_item_next, 'chat', v_uid, v_now - interval '3 days')
  returning id into v_branch_next;

  insert into public.messages (branch_id, user_id, body, created_at) values
    (v_branch_next, v_uid, '【自分】次に出す機能、「予算の通知」と「レシートの読み取り」のどちらがいいか意見をください。',
     v_now - interval '3 days'),
    (v_branch_next, v_uid, '【セッション A】予算の通知は今の表だけで作れます。2 日ほどです。レシートの読み取りは外の API が要り、使うたびに費用がかかります。',
     v_now - interval '3 days' + interval '15 minutes'),
    (v_branch_next, v_uid, '【セッション B】試してくれた人の声では、レシートのほうが多かったです。ただ、費用の見積もりはまだです。',
     v_now - interval '2 days' - interval '8 hours');

  -- ---- 話し合い 3：作業の記録（ツアーの歩み 1 が指す。いちばん新しく動いた話し合い） ----
  insert into public.branches (project_id, title, origin, created_by, created_at)
  values (v_project_id, '11/27 夜の作業の記録', 'meeting', v_uid, v_now - interval '1 day')
  returning id into v_branch_log;

  insert into public.messages (branch_id, user_id, body, created_at) values
    (v_branch_log, v_uid,
     E'【作業の記録】11/27 夜（セッション A：ログイン、セッション B：一覧画面、セッション C：DB）\n'
     || E'・セッション C：expenses の表に created_at の列を足した（作業の報告のみ）\n'
     || E'・ログインしたあとの最初の画面は「今月の支出」にすることにした（自分）\n'
     || E'・ブラウザで動かすテストは Playwright で書く。最初の 1 本はセッション B が 11/30 までに書く\n'
     || E'・セッション A から質問：マジックリンクのメールの文面は日本語だけでよいか → 日本語だけでよい\n'
     || E'・CSV の書き出しは、使う人から声が出るまで作らない。今は保留',
     v_now - interval '1 day');
end;
$$;

revoke execute on function public.demo_seed_sales(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.demo_seed_pta(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.demo_seed_dev(uuid, uuid, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------
-- RPC：デモのプロジェクトを作る（場面つき）
-- 戻り値：プロジェクトの id
-- ---------------------------------------------------------------
drop function public.create_demo_project();

create or replace function public.create_demo_project(p_scene text default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_now timestamptz := now();
  v_expired uuid[];
  -- null：場面を言っていない（持っていればそれを開く）
  v_scene text := case
    when p_scene is null then null
    when p_scene in ('sales', 'pta', 'dev') then p_scene
    else 'sales'
  end;
  v_project_id uuid;
  v_current_scene text;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not public.is_anonymous_user() then
    raise exception 'not_anonymous' using errcode = '42501';
  end if;

  -- 片付けでユーザーが消えたあとに、古いトークンで呼ばれたとき
  if not exists (select 1 from public.profiles p where p.id = v_uid) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  -- 同じ人が 2 回続けて押しても 1 つだけ作る
  perform pg_advisory_xact_lock(hashtext('branchchat.demo:' || v_uid::text));

  -- ---- 片付け：24 時間たったデモのプロジェクト（is_demo = true だけ） ----
  select coalesce(array_agg(old.id), array[]::uuid[]) into v_expired
  from (
    select p.id from public.projects p
    where p.is_demo = true
      and p.created_at < v_now - interval '24 hours'
    order by p.created_at
    limit 100
  ) old;

  if cardinality(v_expired) > 0 then
    -- 反映のお願いを先に消す（0019 と同じ理由）
    delete from public.merge_requests r
    using public.branches b
    where b.id = r.branch_id and b.project_id = any (v_expired);

    delete from public.projects p
    where p.id = any (v_expired) and p.is_demo = true;
  end if;

  -- ---- 片付け：24 時間たった匿名ユーザーで、どのプロジェクトにも入っていない人 ----
  begin
    delete from auth.users u
    where u.id in (
      select a.id from auth.users a
      where a.is_anonymous = true
        and a.created_at < v_now - interval '24 hours'
        and a.id <> v_uid
        and not exists (select 1 from public.project_members m where m.user_id = a.id)
      order by a.created_at
      limit 100
    );
  exception when insufficient_privilege then
    null;
  end;

  -- ---- すでに持っていれば ----
  select p.id, coalesce(p.demo_scene, 'sales') into v_project_id, v_current_scene
  from public.projects p
  join public.project_members m on m.project_id = p.id and m.user_id = v_uid
  where p.is_demo = true
  order by p.created_at desc
  limit 1;

  if v_project_id is not null then
    -- 場面を言っていない・同じ場面：そのまま開く
    if v_scene is null or v_scene = v_current_scene then
      return v_project_id;
    end if;

    -- 違う場面：本人が作ったデモのプロジェクトだけを消して、作り直す
    delete from public.merge_requests r
    using public.branches b, public.projects p
    where b.id = r.branch_id and p.id = b.project_id
      and p.is_demo = true and p.created_by = v_uid;

    delete from public.projects p
    where p.is_demo = true and p.created_by = v_uid;
  end if;

  v_scene := coalesce(v_scene, 'sales');

  -- 表示名が空なら「あなた（デモ）」にする（匿名の人はメールアドレスが無く、名前が空になるため）
  update public.profiles
  set display_name = 'あなた（デモ）'
  where id = v_uid and btrim(display_name) = '';

  -- ---- プロジェクト（作った人が owner になる：handle_new_project） ----
  insert into public.projects (name, created_by, is_demo, demo_scene)
  values (
    case v_scene
      when 'pta' then '見本：さくら小 PTA 運営委員会'
      when 'dev' then '見本：家計簿アプリの開発（AI 3 体で並行）'
      else '見本：A 社への新サービスの提案'
    end,
    v_uid, true, v_scene
  )
  returning id into v_project_id;

  if v_scene = 'pta' then
    perform public.demo_seed_pta(v_project_id, v_uid, v_now);
  elsif v_scene = 'dev' then
    perform public.demo_seed_dev(v_project_id, v_uid, v_now);
  else
    perform public.demo_seed_sales(v_project_id, v_uid, v_now);
  end if;

  return v_project_id;
end;
$$;

revoke execute on function public.create_demo_project(text) from public, anon;
grant execute on function public.create_demo_project(text) to authenticated;
