-- branchchat：デモの入口（担当S）
-- docs/decisions.md「デプロイナウコンテストに向けて」：1 人ずつ自分専用のデモのプロジェクト。
-- 「デモで入る」→ Supabase の匿名ログイン → create_demo_project() で見本のデータ入りのプロジェクトを作る。
--
-- 1. projects.is_demo：デモのプロジェクトの印。画面からは入れられない・変えられない（列の権限）。
--    入れられると、ふつうのプロジェクトに印を付けて 24 時間後に消させることができてしまうため
-- 2. is_anonymous_user()：呼んだ人が匿名ログインの人か。JWT の is_anonymous、または auth.users.is_anonymous
--    （どちらかが true なら匿名とみなす。厳しいほうに倒す）
-- 3. 匿名の人ができないこと：新しいプロジェクトを作る（projects_insert のポリシー）・メンバーを招待する
--    （add_member_by_email）・AI セッションの鍵を発行する（issue_agent_token）。エラーは demo_not_allowed
-- 4. create_demo_project()：匿名の人だけ。1 人 1 つまで（あれば同じ id を返す）
--    片付け：呼ばれるたびに、作ってから 24 時間たった is_demo = true のプロジェクトを消す（cascade）。
--    is_demo = false のプロジェクトには触らない。あわせて、24 時間たった匿名ユーザーのうち、
--    どのプロジェクトにも入っていない人を auth.users から消す（権限が無い環境では何もしない）
--
-- 見本の人の発言：auth.users を作らずに済むよう、メッセージはデモの人自身（user_id = 本人）の発言として入れ、
-- 本文の先頭に「【営業 佐藤】」のように話した人の名前を書く。デモの人の表示名は「あなた（デモ）」にする。
--
-- エラー（短いコード）
--   not_authenticated（28000）  ログインしていない・ユーザーが消えている
--   not_anonymous（42501）      匿名ログインの人ではない（ふつうのアカウントはデモを作れない）
--   demo_not_allowed（42501）   デモの人には使えない操作

-- ---------------------------------------------------------------
-- 列：デモの印
-- ---------------------------------------------------------------
alter table public.projects add column is_demo boolean not null default false;
create index projects_is_demo_created_at_idx on public.projects (created_at) where is_demo;

-- 画面から入れられる列を絞る（is_demo を入れさせない）。
-- 画面（components/projects/ProjectListScreen.tsx）が送るのは name だけ。id はテストで決めた値を入れるため残す
revoke insert on public.projects from authenticated;
grant insert (id, name, created_by, stale_after_days) on public.projects to authenticated;
-- UPDATE は 0004・0007 で name・stale_after_days だけ。is_demo は変えられない

-- ---------------------------------------------------------------
-- 匿名ログインの人か
-- ---------------------------------------------------------------
create or replace function public.is_anonymous_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
    or exists (
      select 1 from auth.users u
      where u.id = (select auth.uid()) and u.is_anonymous
    );
$$;

revoke execute on function public.is_anonymous_user() from public, anon;
grant execute on function public.is_anonymous_user() to authenticated;

-- ---------------------------------------------------------------
-- 匿名の人は新しいプロジェクトを作れない（デモのプロジェクトは下の RPC が作る）
-- ---------------------------------------------------------------
drop policy projects_insert on public.projects;
create policy projects_insert on public.projects
  for insert to authenticated
  with check (created_by = (select auth.uid()) and not public.is_anonymous_user());

-- ---------------------------------------------------------------
-- 匿名の人はメンバーを招待できない（0002 と同じ中身に、匿名の確かめを足したもの）
-- ---------------------------------------------------------------
create or replace function public.add_member_by_email(p_project_id uuid, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_display_name text;
  v_inserted int;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if public.is_anonymous_user() then
    raise exception 'demo_not_allowed' using errcode = '42501';
  end if;

  if not public.is_project_owner(p_project_id) then
    raise exception 'not_owner' using errcode = '42501';
  end if;

  select u.id into v_user_id
  from auth.users u
  where lower(u.email) = lower(btrim(p_email))
  limit 1;

  if v_user_id is null then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;

  insert into public.project_members (project_id, user_id, role)
  values (p_project_id, v_user_id, 'member')
  on conflict (project_id, user_id) do nothing;
  get diagnostics v_inserted = row_count;

  select p.display_name into v_display_name from public.profiles p where p.id = v_user_id;

  return jsonb_build_object(
    'status', case when v_inserted > 0 then 'added' else 'already_member' end,
    'user_id', v_user_id,
    'display_name', v_display_name
  );
end;
$$;

revoke execute on function public.add_member_by_email(uuid, text) from public, anon;
grant execute on function public.add_member_by_email(uuid, text) to authenticated;

-- ---------------------------------------------------------------
-- 匿名の人は AI セッションの鍵を発行できない（0016 と同じ中身に、匿名の確かめを足したもの）
-- ---------------------------------------------------------------
create or replace function public.issue_agent_token(p_project_id uuid, p_name text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := btrim(coalesce(p_name, ''));
  v_token text;
  v_row public.agent_tokens%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if public.is_anonymous_user() then
    raise exception 'demo_not_allowed' using errcode = '42501';
  end if;

  if p_project_id is null or not public.is_project_member(p_project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if not public.is_project_owner(p_project_id) then
    raise exception 'not_owner' using errcode = '42501';
  end if;

  if char_length(v_name) not between 1 and 50 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;

  -- 使えるトークンは 1 プロジェクト 20 個まで（作りっぱなしを防ぐ）
  if (select count(*) from public.agent_tokens t
      where t.project_id = p_project_id and t.revoked_at is null) >= 20 then
    raise exception 'too_many_tokens' using errcode = '54000';
  end if;

  v_token := 'bca_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');

  insert into public.agent_tokens (project_id, name, token_hash, token_hint, created_by)
  values (
    p_project_id, v_name,
    encode(sha256(convert_to(v_token, 'UTF8')), 'hex'),
    left(v_token, 10),
    v_uid
  )
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'name', v_row.name,
    'token', v_token,
    'token_hint', v_row.token_hint,
    'created_at', v_row.created_at
  );
end;
$$;

revoke execute on function public.issue_agent_token(uuid, text) from public, anon;
grant execute on function public.issue_agent_token(uuid, text) to authenticated;

-- ---------------------------------------------------------------
-- RPC：デモのプロジェクトを作る（匿名の人だけ。1 人 1 つまで）
-- 戻り値：プロジェクトの id
-- ---------------------------------------------------------------
create or replace function public.create_demo_project()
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
  v_project_id uuid;
  -- 決まったこと
  v_item_discount uuid;
  v_item_deadline uuid;
  v_item_quote uuid;
  v_item_casestudy uuid;
  v_item_maintenance uuid;
  v_item_meeting uuid;
  -- 話し合い
  v_branch_maintenance uuid;
  v_branch_casestudy uuid;
  v_branch_minutes uuid;
  v_last_message uuid;
  v_merge_request uuid;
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
    -- 反映のお願いを先に消す。プロジェクトの cascade に任せると、main 項目の set null（反映のお願いの項目の更新）と
    -- 反映のお願いの削除の順番しだいで、外部キーの確かめに引っかかることがあるため
    delete from public.merge_requests r
    using public.branches b
    where b.id = r.branch_id and b.project_id = any (v_expired);

    delete from public.projects p
    where p.id = any (v_expired) and p.is_demo = true;
  end if;

  -- ---- 片付け：24 時間たった匿名ユーザーで、どのプロジェクトにも入っていない人 ----
  -- auth.users を消す権限が無い環境では、何もしないで続ける（デモの入口は止めない）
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

  -- ---- すでに持っていれば、それを返す ----
  select p.id into v_project_id
  from public.projects p
  join public.project_members m on m.project_id = p.id and m.user_id = v_uid
  where p.is_demo = true
  order by p.created_at desc
  limit 1;

  if v_project_id is not null then
    return v_project_id;
  end if;

  -- 表示名が空なら「あなた（デモ）」にする（匿名の人はメールアドレスが無く、名前が空になるため）
  update public.profiles
  set display_name = 'あなた（デモ）'
  where id = v_uid and btrim(display_name) = '';

  -- ---- プロジェクト（作った人が owner になる：handle_new_project） ----
  insert into public.projects (name, created_by, is_demo)
  values ('見本：A 社への新サービスの提案', v_uid, true)
  returning id into v_project_id;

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

  -- 確かめ待ちにする（open_merge_request と同じ書き方）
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

  -- ---- 話し合い 3：議事録（AI の下書きを試せるように、決まったことを含む） ----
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

  return v_project_id;
end;
$$;

revoke execute on function public.create_demo_project() from public, anon;
grant execute on function public.create_demo_project() to authenticated;
