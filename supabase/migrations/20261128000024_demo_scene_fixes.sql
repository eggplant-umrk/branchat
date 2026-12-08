-- branchchat：場面の見本の直し（担当 F2。なりきりの受け入れ係の声から）
-- create_demo_project の守り（匿名だけ・1 人 1 つ・24 時間の掃除・本人のデモだけ消す）は 0023 のまま変えない。
--
-- 1. 営業の見本（demo_seed_sales）
--    - AI を試す議事録（11/27 社内打ち合わせ）から「次回の打ち合わせは 12/4」を外し、
--      決まったことにならない雑談・相づちの行を足す
--    - 期限をそろえる：議事録の「12/5 までに」（12/5 は土曜日）を「12/4（金）までに」に。
--      話し合いの「金曜までに」は、タスク「導入事例の資料をそろえる」の期限（金曜日）と同じ日付を添える
--    - 保留「初回の打ち合わせはオンラインか対面か」に結論が出ているのに保留のまま、の食い違いを直す：
--      結論が出ているので決定「初回の打ち合わせは対面で行う」にする（決定 3・タスク 2・保留 1）
-- 2. 開発者の見本（demo_seed_dev）
--    - 話し手の呼び方を「セッション A（ログイン担当）」の形にそろえる（「A」だけにならないように）
--    - 「11/27 夜の作業の記録」の時刻を夜（前の日の 22 時、日本時間）にする
--    - 「試してくれた人の声では…」は、作業中の AI ではなく「自分」の発言にする
--    - 作業の記録の中で、「テストは Playwright で書く（道具の決定）」と
--      「最初のテスト 1 本を セッション B が 11/30 までに書く（作業）」を別々の発言・別々の行にする
-- 3. reset_demo_project()：デモの帯の「入り直す」。今の場面の見本を作り直す（新しく入ったのと同じ状態に）。
--    本人のデモを消してから create_demo_project(今の場面) を呼ぶので、守りは create_demo_project と同じ
-- PTA の見本（demo_seed_pta）は変えない。

-- ---------------------------------------------------------------
-- 見本：営業チームの商談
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
  -- 「金曜までに」の金曜日：3 日後から数えて最初の金曜日（タスクの期限と話し合いの言葉をそろえる）
  v_friday date := (current_date + 3) + ((5 - extract(isodow from current_date + 3)::int + 7) % 7);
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
  -- ---- 決まったこと（決定 3・タスク 2・保留 1） ----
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
          '企画の鈴木さんに依頼ずみ。効果の数字が入った版を金曜までに用意してもらう。',
          v_friday,
          v_now - interval '4 days', v_now - interval '4 days')
  returning id into v_item_casestudy;

  insert into public.main_items (project_id, kind, title, body, next_review_date, created_at, updated_at)
  values (v_project_id, 'pending', '保守の料金は月額か年額か',
          '経理の山本さんの確認待ち。',
          current_date + 5,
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
     v_now - interval '2 days' - interval '5 hours');

  -- ---- 話し合い 3：議事録（ツアーの歩み 1 が指す。いちばん新しく動いた話し合い） ----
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
     || E'・田中「A 社の新しい事務所、駅から近くて行きやすかったですね」→ 佐藤「本当に。助かります」',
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
  -- 作業の記録の時刻：前の日の 22 時（日本時間）。今より必ず前で、ほかの話し合いの最後の発言より後になる
  v_log_at timestamptz := (((v_now at time zone 'Asia/Tokyo')::date - 1) + time '22:00') at time zone 'Asia/Tokyo';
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
          '11/24 にセッション A（ログイン担当）の案を採用。パスワードは持たない（忘れた人の対応が要らないため）。',
          v_now - interval '4 days', v_now - interval '4 days');

  insert into public.main_items (project_id, kind, title, body, created_at, updated_at)
  values (v_project_id, 'decision', '金額は円の整数で持つ',
          '11/25 にセッション C（DB 担当）と相談して決定。小数は使わない（1 円未満の計算が出ないため）。',
          v_now - interval '3 days', v_now - interval '3 days');

  insert into public.main_items (project_id, kind, title, body, assignee_id, due_date, ball_holder_id, created_at, updated_at)
  values (v_project_id, 'task', '支出の一覧画面を作る',
          'セッション B（一覧画面担当）が作業中。表の名前が決まってから仕上げる。',
          v_uid, current_date + 3, v_uid,
          v_now - interval '3 days', v_now - interval '3 days');

  insert into public.main_items (project_id, kind, title, body, due_date, created_at, updated_at)
  values (v_project_id, 'task', '次に出す機能の案を比べる',
          '「予算の通知」と「レシートの読み取り」の手間と効果を、セッション A（ログイン担当）に書き出してもらう。',
          current_date + 7,
          v_now - interval '3 days', v_now - interval '3 days')
  returning id into v_item_next;

  insert into public.main_items (project_id, kind, title, body, next_review_date, created_at, updated_at)
  values (v_project_id, 'pending', '表の名前は単数か複数か',
          'セッション B（一覧画面担当）とセッション C（DB 担当）で書き方が食い違っている（expense と expenses）。',
          current_date + 2,
          v_now - interval '2 days', v_now - interval '2 days')
  returning id into v_item_tables;

  -- ---- 話し合い 1：表の名前（確かめ待ちの反映のお願いつき） ----
  insert into public.branches (project_id, title, parent_main_item_id, origin, created_by, created_at)
  values (v_project_id, 'DB の表の名前をそろえる', v_item_tables, 'chat', v_uid, v_now - interval '2 days')
  returning id into v_branch_tables;

  insert into public.messages (branch_id, user_id, body, created_at) values
    (v_branch_tables, v_uid, '【セッション B（一覧画面担当）】一覧画面で expense という表を読もうとしたら、無いと言われました。セッション C（DB 担当）は expenses で作っていますか？',
     v_now - interval '2 days'),
    (v_branch_tables, v_uid, '【セッション C（DB 担当）】はい、Supabase の見本に合わせて複数形で作りました。categories も複数形です。',
     v_now - interval '2 days' + interval '10 minutes'),
    (v_branch_tables, v_uid, '【セッション A（ログイン担当）】ログインのほうも profiles（複数形）なので、複数形にそろえるのがよさそうです。',
     v_now - interval '2 days' + interval '30 minutes');
  insert into public.messages (branch_id, user_id, body, created_at)
  values (v_branch_tables, v_uid, '【自分】では、表の名前は英語の複数形にそろえます。セッション B（一覧画面担当）は読み先を expenses に直してください。',
          v_now - interval '1 day' - interval '6 hours')
  returning id into v_last_message;

  insert into public.merge_requests (branch_id, status, created_by, created_at)
  values (v_branch_tables, 'draft', v_uid, v_now - interval '29 hours')
  returning id into v_merge_request;

  insert into public.merge_request_items (merge_request_id, op, kind, title, body, source_message_ids)
  values (v_merge_request, 'add', 'decision', '表の名前は英語の複数形にそろえる',
          'expenses・categories・profiles。セッション B（一覧画面担当）が一覧画面の読み先を直す。', array[v_last_message]);

  insert into public.merge_request_items (merge_request_id, op, target_main_item_id, conclusion, source_message_ids)
  values (v_merge_request, 'close', v_item_tables, '複数形にそろえる', array[v_last_message]);

  update public.merge_requests set status = 'open', opened_at = v_now - interval '29 hours'
  where id = v_merge_request;
  perform set_config('branchchat.allow_state', 'on', true);
  update public.branches set state = 'merge_pending' where id = v_branch_tables;
  perform set_config('branchchat.allow_state', '', true);

  -- ---- 話し合い 2：次に出す機能（話し合い中） ----
  -- 試してくれた人の声を知っているのは人（自分）なので、作業中の AI ではなく「自分」の発言にする
  insert into public.branches (project_id, title, parent_main_item_id, origin, created_by, created_at)
  values (v_project_id, '次に出す機能をどれにするか', v_item_next, 'chat', v_uid, v_now - interval '3 days')
  returning id into v_branch_next;

  insert into public.messages (branch_id, user_id, body, created_at) values
    (v_branch_next, v_uid, '【自分】次に出す機能、「予算の通知」と「レシートの読み取り」のどちらがいいか意見をください。',
     v_now - interval '3 days'),
    (v_branch_next, v_uid, '【セッション A（ログイン担当）】予算の通知は今の表だけで作れます。2 日ほどです。レシートの読み取りは外の API が要り、使うたびに費用がかかります。',
     v_now - interval '3 days' + interval '15 minutes'),
    (v_branch_next, v_uid, '【自分】試してくれた人の声では、レシートのほうが多かったです。ただ、費用の見積もりはまだです。',
     v_now - interval '2 days' - interval '8 hours');

  -- ---- 話し合い 3：作業の記録（ツアーの歩み 1 が指す。いちばん新しく動いた話し合い） ----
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

revoke execute on function public.demo_seed_sales(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.demo_seed_dev(uuid, uuid, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------
-- RPC：デモに入り直す（今の場面の見本を作り直す）
-- 戻り値：新しいプロジェクトの id
-- - 匿名でない人・ログインしていない人は create_demo_project と同じエラー
-- - 持っているデモ（本人が作った is_demo = true のものだけ）を消してから、同じ場面で作る。無ければ営業の見本
-- ---------------------------------------------------------------
create or replace function public.reset_demo_project()
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_scene text;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not public.is_anonymous_user() then
    raise exception 'not_anonymous' using errcode = '42501';
  end if;

  if not exists (select 1 from public.profiles p where p.id = v_uid) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  -- create_demo_project と同じ鍵（同じ人が続けて押しても 1 つだけ）
  perform pg_advisory_xact_lock(hashtext('branchchat.demo:' || v_uid::text));

  select coalesce(p.demo_scene, 'sales') into v_scene
  from public.projects p
  join public.project_members m on m.project_id = p.id and m.user_id = v_uid
  where p.is_demo = true
  order by p.created_at desc
  limit 1;

  -- 本人が作ったデモのプロジェクトだけを消す（反映のお願いを先に消す：0019 と同じ理由）
  delete from public.merge_requests r
  using public.branches b, public.projects p
  where b.id = r.branch_id and p.id = b.project_id
    and p.is_demo = true and p.created_by = v_uid;

  delete from public.projects p
  where p.is_demo = true and p.created_by = v_uid;

  return public.create_demo_project(coalesce(v_scene, 'sales'));
end;
$$;

revoke execute on function public.reset_demo_project() from public, anon;
grant execute on function public.reset_demo_project() to authenticated;
