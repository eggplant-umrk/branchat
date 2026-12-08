-- デモの見本の食い違いを直す（第8周 F9。docs/decisions.md の「見本の変わった記録の経路」）
--
-- 1. 見本の決まったことが、変わった記録ではすべて「PM が『項目を追加』で作成」と出て、
--    本文の「11/20 の社内打ち合わせで決定（営業 佐藤・経理 山本）」などと食い違っていた。「人」の絞り込みも PM だけだった。
--    → 本文で「会議で決まった」と書いてある項目は、話し合い（反映ずみ）の反映のお願いを反映した記録にする。
--      2 人目が入ったら（join_demo_project）、その反映のお願いは 2 人目（営業・役員）が出した形にし、
--      2 人目が作ったことにしてよい項目（営業：導入事例の資料、PTA：申し送り書）の「項目を追加」の記録も 2 人目にする。
--      本文の人の名前（営業 佐藤など）は、会議に出た人（話し合いの札と同じ登場人物）なので、そのまま残す。
--    ・営業：「A 社への値引きは 5% まで」← 話し合い「A 社への値引きをどこまで認めるか」
--    ・PTA ：「もちつき大会は 1/16（土）」「PTA 会費は月 200 円のまま」← 話し合い「11/13 運営委員会で決まったこと」
--    ・開発者：「ログインはメールのマジックリンクにする」← 話し合い「ログインの方式をどうするか」（AI 3 体の言い合いを自分が裁く）
-- 2. 開発者の見本：確かめ待ちの話し合い「DB の表の名前をそろえる」を、セッション B と C の意見が分かれている言い合いにする
--    （セッション A は「決めてもらわないと手を止めるしかない」。裁くのは自分）
--
-- 変える関数
--   ・demo_merged_discussion（新）：反映ずみの話し合いを 1 つ作り、指定の項目の「追加」の記録をその反映のお願いの記録にする
--   ・demo_route_history（新）：場面ごとに上の関数を呼ぶ
--   ・demo_seed_dev：0026 と同じ中身で、「DB の表の名前をそろえる」の発言だけ違う
--   ・join_demo_project：0031 と同じ中身で、最後に見本の記録を 2 人目に付け替える所だけ違う
--   ・create_demo_project：0031 と同じ中身で、demo_route_history を呼ぶ所だけ違う
-- 見本の話し合いは 1 つずつ増える（どの場面も 4 つ。うち 1 つは反映ずみ）。反映ずみなので、案内の歩み 1 が指す話し合いは変わらない

-- ---------------------------------------------------------------
-- 見本：反映ずみの話し合いを作り、項目の「追加」の記録をその反映のお願いの記録にする（create_demo_project の中からだけ）
-- p_lines：発言（先頭に話し手の札）。最初の発言は p_first_at、そのあと p_step ずつ
-- p_items：この反映のお願いで足したことにする項目（見本の関数が作ったもの）
-- 反映の日時は項目の作成日（いちばん早いもの）にする。戻り値：話し合いの id
-- ---------------------------------------------------------------
create or replace function public.demo_merged_discussion(
  p_project_id uuid,
  p_uid uuid,
  p_title text,
  p_lines text[],
  p_first_at timestamptz,
  p_step interval,
  p_items uuid[]
)
returns uuid
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_branch uuid;
  v_request uuid;
  v_last_message uuid;
  v_last_at timestamptz;
  v_merged_at timestamptz;
  v_i int;
begin
  select min(mi.created_at) into v_merged_at
  from public.main_items mi
  where mi.project_id = p_project_id and mi.id = any (p_items);

  if v_merged_at is null then
    return null;
  end if;

  insert into public.branches (project_id, title, origin, created_by, created_at)
  values (p_project_id, p_title, 'chat', p_uid, p_first_at)
  returning id into v_branch;

  for v_i in 1 .. coalesce(array_length(p_lines, 1), 0) loop
    v_last_at := p_first_at + p_step * (v_i - 1);
    insert into public.messages (branch_id, user_id, body, created_at)
    values (v_branch, p_uid, p_lines[v_i], v_last_at)
    returning id into v_last_message;
  end loop;

  insert into public.merge_requests (branch_id, status, created_by, created_at)
  values (v_branch, 'draft', p_uid, v_last_at + interval '5 minutes')
  returning id into v_request;

  insert into public.merge_request_items (
    merge_request_id, op, kind, title, body, assignee_id, due_date, ball_holder_id, next_review_date, source_message_ids
  )
  select v_request, 'add', mi.kind, mi.title, mi.body, mi.assignee_id, mi.due_date, mi.ball_holder_id,
         mi.next_review_date, array[v_last_message]
  from public.main_items mi
  where mi.project_id = p_project_id and mi.id = any (p_items)
  order by mi.created_at, mi.title;

  update public.merge_requests
  set status = 'merged', opened_at = v_last_at + interval '5 minutes', merged_by = p_uid, merged_at = v_merged_at
  where id = v_request;

  perform set_config('branchchat.allow_state', 'on', true);
  update public.branches set state = 'merged' where id = v_branch;
  perform set_config('branchchat.allow_state', '', true);

  -- 「項目を追加」の記録（log_main_item_added が残したもの）を、反映のお願いの記録にする
  update public.main_history h
  set merge_request_id = v_request, manual = false, changed_by = null, created_at = v_merged_at
  where h.project_id = p_project_id
    and h.main_item_id = any (p_items)
    and h.op = 'add'
    and h.merge_request_id is null;

  return v_branch;
end;
$$;

revoke execute on function public.demo_merged_discussion(uuid, uuid, text, text[], timestamptz, interval, uuid[])
  from public, anon, authenticated;

-- ---------------------------------------------------------------
-- 見本：場面ごとに、本文で「会議で決まった」と書いてある項目を、反映ずみの話し合いからの記録にする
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

-- ---------------------------------------------------------------
-- 見本：AI を何体も並べて開発する人（0026 と同じ中身で、「DB の表の名前をそろえる」の発言だけ違う）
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
  -- 作業の記録の時刻：前の日の 22 時（日本時間）。今より必ず前で、ほかの話し合いの最後の発言より後になる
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
     v_night3 + interval '50 minutes');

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

revoke execute on function public.demo_seed_dev(uuid, uuid, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------
-- RPC：2 人目が合言葉でデモのプロジェクトに入る（0031 と同じ中身で、最後の「見本の記録を 2 人目に付け替える」所だけ違う）
-- ---------------------------------------------------------------
create or replace function public.join_demo_project(p_code text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_invite public.demo_partner_invites%rowtype;
  v_scene text;
  v_bound_owner uuid;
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

  if p_code is null or char_length(p_code) > 200 then
    raise exception 'invalid_code' using errcode = '22023';
  end if;

  select i.* into v_invite
  from public.demo_partner_invites i
  where i.code_hash = encode(sha256(convert_to(p_code, 'UTF8')), 'hex')
  for update;

  if not found or v_invite.expires_at <= now() or v_invite.owner_id = v_uid then
    raise exception 'invalid_code' using errcode = '22023';
  end if;

  -- 同じプロジェクトに 2 人同時に入らないように、owner の鍵（create_demo_project と同じ）で順番にする
  perform pg_advisory_xact_lock(hashtext('branchchat.demo:' || v_invite.owner_id::text));

  -- 入れるのは、どのプロジェクトにも入っていない人だけ（自分のデモを持っている人・ほかのデモに入っている人は入れない）
  if exists (select 1 from public.project_members m where m.user_id = v_uid) then
    raise exception 'demo_not_allowed' using errcode = '42501';
  end if;

  -- 一度組んだ相手は、同じ owner のデモにだけ入れる（入り直し・場面を変えたとき）
  select d.owner_id into v_bound_owner from public.demo_partners d where d.user_id = v_uid;
  if v_bound_owner is not null and v_bound_owner <> v_invite.owner_id then
    raise exception 'demo_not_allowed' using errcode = '42501';
  end if;

  -- プロジェクトがまだ owner のデモで、相手がまだいないこと
  select coalesce(p.demo_scene, 'sales') into v_scene
  from public.projects p
  where p.id = v_invite.project_id and p.is_demo = true and p.created_by = v_invite.owner_id;

  if v_scene is null or v_scene not in ('sales', 'pta')
     or exists (select 1 from public.project_members m
                where m.project_id = v_invite.project_id and m.user_id <> v_invite.owner_id) then
    raise exception 'demo_not_allowed' using errcode = '42501';
  end if;

  insert into public.demo_partners (user_id, owner_id)
  values (v_uid, v_invite.owner_id)
  on conflict (user_id) do nothing;

  insert into public.project_members (project_id, user_id, role)
  values (v_invite.project_id, v_uid, 'member');

  -- 合言葉は一度きり
  delete from public.demo_partner_invites i where i.project_id = v_invite.project_id;

  -- 表示名：場面の役割（画面の「視点」と同じ言葉）
  update public.profiles
  set display_name = case v_scene when 'pta' then '役員' else '営業' end
  where id = v_uid;
  update public.profiles
  set display_name = case v_scene when 'pta' then '会長' else 'PM' end
  where id = v_invite.owner_id;

  -- 見本の確かめ待ちの反映のお願い（と、その話し合い）を、出す側が出した形にする
  update public.branches b
  set created_by = v_uid
  where b.project_id = v_invite.project_id
    and b.created_by = v_invite.owner_id
    and exists (
      select 1 from public.merge_requests r
      where r.branch_id = b.id and r.status = 'open' and r.agent_token_id is null
    );

  update public.merge_requests r
  set created_by = v_uid
  from public.branches b
  where b.id = r.branch_id
    and b.project_id = v_invite.project_id
    and r.status = 'open'
    and r.created_by = v_invite.owner_id
    and r.agent_token_id is null;

  -- 第8周：見本の反映ずみの反映のお願い（反映の日時がプロジェクトを作るより前のもの）も、出す側が出した形にする。
  -- 反映したのは owner のまま（営業が出した反映のお願いを PM が反映した記録になる）
  update public.branches b
  set created_by = v_uid
  from public.merge_requests r, public.projects p
  where r.branch_id = b.id
    and p.id = b.project_id
    and b.project_id = v_invite.project_id
    and b.created_by = v_invite.owner_id
    and r.status = 'merged'
    and r.merged_at < p.created_at
    and r.agent_token_id is null;

  update public.merge_requests r
  set created_by = v_uid
  from public.branches b, public.projects p
  where b.id = r.branch_id
    and p.id = b.project_id
    and b.project_id = v_invite.project_id
    and r.status = 'merged'
    and r.created_by = v_invite.owner_id
    and r.merged_at < p.created_at
    and r.agent_token_id is null;

  -- 出す側が自分で足した見本の項目（営業：導入事例の資料、PTA：申し送り書）の「項目を追加」の記録も、出す側にする
  update public.main_history h
  set changed_by = v_uid
  from public.main_items mi, public.projects p
  where mi.id = h.main_item_id
    and p.id = h.project_id
    and h.project_id = v_invite.project_id
    and h.op = 'add'
    and h.manual
    and h.changed_by = v_invite.owner_id
    and h.created_at < p.created_at
    and mi.title = case v_scene when 'pta' then '来年度への申し送り書をまとめる' else '導入事例の資料をそろえる' end;

  return v_invite.project_id;
end;
$$;

revoke execute on function public.join_demo_project(text) from public, anon;
grant execute on function public.join_demo_project(text) to authenticated;

-- ---------------------------------------------------------------
-- RPC：デモのプロジェクトを作る（0031 と同じ中身で、demo_route_history を呼ぶ所だけ違う）
-- ---------------------------------------------------------------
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

  -- 2 人目（出す側）はデモを作れない（0030）
  if exists (select 1 from public.demo_partners d where d.user_id = v_uid) then
    raise exception 'demo_partner' using errcode = '42501';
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

  -- ---- 片付け：24 時間たった匿名ユーザーで、どのプロジェクトにも入っていない人（2 人目も入る） ----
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

  -- 表示名を「あなた（デモ）」にする（名前が空のとき・2 人目が入って役割の名前になっていたとき）
  update public.profiles
  set display_name = 'あなた（デモ）'
  where id = v_uid
    and (btrim(display_name) = '' or display_name in ('PM（あなた）', '会長（あなた）', 'PM', '会長'));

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
    -- 確かめ待ちの反映のお願いは、AI セッションが出した形（0030）
    perform public.demo_mark_agent_request(v_project_id, v_uid);
  else
    perform public.demo_seed_sales(v_project_id, v_uid, v_now);
  end if;

  -- 本文で「会議で決まった」と書いてある項目は、反映ずみの話し合いからの記録にする（0032）
  perform public.demo_route_history(v_project_id, v_uid, v_scene);

  -- 見本の項目の作成の記録の日時を、項目の作成日にそろえる（0027）
  perform public.demo_align_history(v_project_id);

  return v_project_id;
end;
$$;

revoke execute on function public.create_demo_project(text) from public, anon;
grant execute on function public.create_demo_project(text) to authenticated;
