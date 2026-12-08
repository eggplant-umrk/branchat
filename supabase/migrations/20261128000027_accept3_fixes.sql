-- branchchat：場面ごとの受け入れ（第3回）で落ちた所の直し（担当 F3）
--
-- 1. 下書きを作り直すと項目が重なる
--    「決まったことの下書きを作る」をもう一度押すと、前の下書きに足していたので、言い回しだけ違う同じ項目が並んだ。
--    ・merge_request_items に from_ai（AI が入れて、まだ人が手を入れていない項目）を足す
--      add_candidates_to_draft が入れた行だけ true。人が中身を直すと false になる（トリガー）。人は直接この列を書けない（列の権限を渡さない）
--    ・新しい RPC redo_ai_draft：下書き（status = draft）の from_ai の項目を消してから、新しい候補を入れる。
--      人が手で直した・足した項目は残す。確かめ待ち（open）なら何もしない
-- 2. AI の下書きで、担当・期限・見直す日が欄に入らない
--    add_candidates_to_draft が候補の due_date・next_review_date・assignee_id を受け取って入れる
--    （期限は「やること」、見直す日は「保留」だけ。担当はプロジェクトのメンバーだけ。形が違えば欄を空にして項目は入れる）
-- 3. 営業の見本（demo_seed_sales）の話の流れ
--    ・11/27 の議事録の雑談「A 社の新しい事務所、行きやすかった」は、初回の打ち合わせ（12/2 に A 社の本社で）の前なので食い違う → 天気の雑談に替える
--    ・「11/22 にメールで回答」が日曜日だった → 6 日前から土日を避けてさかのぼった平日の日付にする（項目の作成日も同じ日に）
-- 4. 見本の変わった記録の日時が、項目の作成日とずれる（PTA の「もち米 30 kg」が 11/18 作成なのに、記録は 11/28）
--    作ったときの記録（main_history の add）は、トリガーが入れた時刻（= デモを開いた時刻）になっていた。
--    create_demo_project の最後に、見本の項目の作成の記録の日時を、項目の作成日にそろえる（どの場面も）

-- ---------------------------------------------------------------
-- 1. from_ai
-- ---------------------------------------------------------------
alter table public.merge_request_items
  add column if not exists from_ai boolean not null default false;

comment on column public.merge_request_items.from_ai is
  'AI（決まったことの下書きを作る）が入れて、まだ人が手を入れていない項目。作り直すときに置き換える対象';

-- 人が中身を直したら、AI が入れたままの項目ではなくなる
create or replace function public.merge_request_items_touch_from_ai()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.from_ai and (
    new.op, new.target_main_item_id, new.kind, new.title, new.body, new.conclusion,
    new.assignee_id, new.due_date, new.ball_holder_id, new.next_review_date, new.source_message_ids
  ) is distinct from (
    old.op, old.target_main_item_id, old.kind, old.title, old.body, old.conclusion,
    old.assignee_id, old.due_date, old.ball_holder_id, old.next_review_date, old.source_message_ids
  ) then
    new.from_ai := false;
  end if;
  return new;
end;
$$;

revoke execute on function public.merge_request_items_touch_from_ai() from public, anon, authenticated;

drop trigger if exists merge_request_items_touch_from_ai on public.merge_request_items;
create trigger merge_request_items_touch_from_ai
  before update on public.merge_request_items
  for each row execute function public.merge_request_items_touch_from_ai();

-- ---------------------------------------------------------------
-- 1・2. 議事録・AI の候補を下書きへ入れる RPC：0015 と同じ中身で、次の所だけ違う
--   ・入れた行は from_ai = true
--   ・候補の due_date（やることだけ）・next_review_date（保留だけ）・assignee_id（メンバーだけ）を入れる
-- ---------------------------------------------------------------
create or replace function public.add_candidates_to_draft(p_branch_id uuid, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_project_id uuid;
  v_state public.branch_state;
  v_request public.merge_requests%rowtype;
  v_elem jsonb;
  v_op text;
  v_kind text;
  v_title text;
  v_body text;
  v_target_text text;
  v_target uuid;
  v_target_kind public.main_item_kind;
  v_sources uuid[];
  v_due date;
  v_review date;
  v_assignee uuid;
  v_text text;
  v_rows jsonb := '[]'::jsonb;
  v_row jsonb;
  v_key text;
  v_seen text[];
  v_added int := 0;
  v_skipped int := 0;
  v_duplicates int := 0;
  c_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  c_date constant text := '^[0-9]{4}-[0-9]{2}-[0-9]{2}$';
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  -- ブランチをクローズする更新と順番に並ぶよう、ブランチの行を for share で読む
  select b.project_id, b.state into v_project_id, v_state
  from public.branches b
  where b.id = p_branch_id
  for share;

  if not found or not public.is_project_member(v_project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if v_state in ('merged', 'closed') then
    raise exception 'branch_closed' using errcode = '55000';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'invalid_items' using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) > 200 then
    raise exception 'too_many_items' using errcode = '22023';
  end if;

  -- 1 回目：形と所属を確かめて、入れる行（jsonb）にする
  for v_elem in select e.value from jsonb_array_elements(p_items) e
  loop
    if jsonb_typeof(v_elem) <> 'object' then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    v_op := v_elem ->> 'op';
    v_kind := v_elem ->> 'kind';
    v_title := nullif(left(regexp_replace(coalesce(v_elem ->> 'title', ''), '^\s+|\s+$', '', 'g'), 200), '');
    v_body := regexp_replace(coalesce(v_elem ->> 'body', ''), '^\s+|\s+$', '', 'g');
    v_target_text := v_elem ->> 'target_main_item_id';

    -- 期限・見直す日：YYYY-MM-DD の正しい日付だけ。違えば欄を空にする（項目は入れる）
    v_due := null;
    v_text := v_elem ->> 'due_date';
    if v_text is not null and v_text ~ c_date then
      begin
        v_due := v_text::date;
      exception when others then
        v_due := null;
      end;
    end if;
    v_review := null;
    v_text := v_elem ->> 'next_review_date';
    if v_text is not null and v_text ~ c_date then
      begin
        v_review := v_text::date;
      exception when others then
        v_review := null;
      end;
    end if;
    -- 担当：このプロジェクトのメンバーだけ
    v_assignee := null;
    v_text := v_elem ->> 'assignee_id';
    if v_text is not null and v_text ~ c_uuid then
      select m.user_id into v_assignee
      from public.project_members m
      where m.project_id = v_project_id and m.user_id = v_text::uuid;
    end if;

    -- 根拠のメッセージは、このブランチのものだけ（順番はそのまま）
    v_sources := '{}';
    if jsonb_typeof(v_elem -> 'source_message_ids') = 'array' then
      select coalesce(array_agg(s.id order by s.ord), '{}') into v_sources
      from (
        select x.value::uuid as id, x.ord
        from jsonb_array_elements_text(v_elem -> 'source_message_ids') with ordinality as x(value, ord)
        where x.value ~ c_uuid
      ) s
      where exists (
        select 1 from public.messages m where m.id = s.id and m.branch_id = p_branch_id
      );
    end if;

    if v_op = 'add' then
      if v_kind is null or v_kind not in ('decision', 'task', 'pending') or v_title is null then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      v_rows := v_rows || jsonb_build_array(jsonb_build_object(
        'op', 'add', 'kind', v_kind, 'title', v_title, 'body', v_body,
        'target_main_item_id', null, 'source_message_ids', to_jsonb(v_sources),
        'due_date', case when v_kind = 'task' then v_due end,
        'next_review_date', case when v_kind = 'pending' then v_review end,
        'assignee_id', v_assignee));

    elsif v_op in ('update', 'close') then
      v_target := null;
      v_target_kind := null;
      if v_target_text is not null and v_target_text ~ c_uuid then
        select mi.id, mi.kind into v_target, v_target_kind
        from public.main_items mi
        where mi.id = v_target_text::uuid and mi.project_id = v_project_id;
      end if;
      if v_target is null then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      -- 完了の候補：本文を結論として入れる。決定・保留で結論（本文）が無ければ入れられないので外す
      if v_op = 'close' and v_target_kind in ('decision', 'pending') and v_body = '' then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      v_rows := v_rows || jsonb_build_array(jsonb_build_object(
        'op', v_op,
        'kind', case when v_op = 'update' and v_kind in ('decision', 'task', 'pending') then v_kind end,
        'title', case when v_op = 'update' then v_title end,
        'body', case when v_op = 'update' then nullif(v_body, '') end,
        'conclusion', case when v_op = 'close' then nullif(left(v_body, 2000), '') end,
        'target_main_item_id', v_target,
        'source_message_ids', to_jsonb(v_sources),
        'due_date', case when v_op = 'update'
          and coalesce(case when v_kind in ('decision', 'task', 'pending') then v_kind end, v_target_kind::text) = 'task'
          then v_due end,
        'next_review_date', case when v_op = 'update'
          and coalesce(case when v_kind in ('decision', 'task', 'pending') then v_kind end, v_target_kind::text) = 'pending'
          then v_review end,
        'assignee_id', case when v_op = 'update' then v_assignee end));

    else
      v_skipped := v_skipped + 1;
    end if;
  end loop;

  -- 入れる先：進行中のマージ依頼の行をロックする。無ければ下書きを作る
  select r.* into v_request
  from public.merge_requests r
  where r.branch_id = p_branch_id and r.status in ('draft', 'open')
  for update;

  if not found then
    -- 入れるものが無いのに空の下書きを作らない
    if jsonb_array_length(v_rows) = 0 then
      return jsonb_build_object(
        'merge_request_id', null, 'status', null,
        'added', 0, 'skipped', v_skipped, 'duplicates', 0);
    end if;

    -- ほかの人が同時に作っていたら、その行（コミットを待ってから）を使う
    insert into public.merge_requests (branch_id, created_by)
    values (p_branch_id, v_uid)
    on conflict (branch_id) where status in ('draft', 'open') do nothing;

    select r.* into v_request
    from public.merge_requests r
    where r.branch_id = p_branch_id and r.status in ('draft', 'open')
    for update;

    if not found then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
  end if;

  -- レビュー待ちなら入れない
  if v_request.status = 'open' then
    return jsonb_build_object(
      'merge_request_id', v_request.id, 'status', 'open',
      'added', 0, 'skipped', v_skipped, 'duplicates', 0);
  end if;

  -- 2 回目：今ある項目・候補どうしで重なるものを外して入れる
  select coalesce(array_agg(jsonb_build_array(
           i.op::text, i.target_main_item_id,
           regexp_replace(regexp_replace(coalesce(i.title, ''), '^\s+|\s+$', '', 'g'), '\s+', ' ', 'g'))::text), '{}')
  into v_seen
  from public.merge_request_items i
  where i.merge_request_id = v_request.id;

  for v_row in select e.value from jsonb_array_elements(v_rows) e
  loop
    v_key := jsonb_build_array(
      v_row ->> 'op', (v_row ->> 'target_main_item_id')::uuid,
      regexp_replace(coalesce(v_row ->> 'title', ''), '\s+', ' ', 'g'))::text;
    if v_key = any(v_seen) then
      v_duplicates := v_duplicates + 1;
      continue;
    end if;
    v_seen := v_seen || v_key;

    insert into public.merge_request_items (
      merge_request_id, op, target_main_item_id, kind, title, body, conclusion, source_message_ids,
      due_date, next_review_date, assignee_id, from_ai
    ) values (
      v_request.id,
      (v_row ->> 'op')::public.merge_op,
      (v_row ->> 'target_main_item_id')::uuid,
      (v_row ->> 'kind')::public.main_item_kind,
      v_row ->> 'title',
      v_row ->> 'body',
      v_row ->> 'conclusion',
      array(select jsonb_array_elements_text(v_row -> 'source_message_ids')::uuid),
      (v_row ->> 'due_date')::date,
      (v_row ->> 'next_review_date')::date,
      (v_row ->> 'assignee_id')::uuid,
      true
    );
    v_added := v_added + 1;
  end loop;

  return jsonb_build_object(
    'merge_request_id', v_request.id, 'status', 'draft',
    'added', v_added, 'skipped', v_skipped, 'duplicates', v_duplicates);
end;
$$;

revoke execute on function public.add_candidates_to_draft(uuid, jsonb) from public, anon;
grant execute on function public.add_candidates_to_draft(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------
-- 1. 下書きを作り直す RPC
--   下書き（draft）にある、AI が入れたままの項目（from_ai）を消してから、新しい候補を add_candidates_to_draft で入れる。
--   人が手で直した・足した項目は残る（新しい候補と同じ内容なら、重なりとして外れる）。
--   確かめ待ち（open）なら何も消さず、add_candidates_to_draft と同じく status = open を返す。
--   戻り値：add_candidates_to_draft の戻り値に replaced（消した AI の項目の数）を足したもの
-- ---------------------------------------------------------------
create or replace function public.redo_ai_draft(p_branch_id uuid, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_project_id uuid;
  v_state public.branch_state;
  v_request public.merge_requests%rowtype;
  v_replaced int := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select b.project_id, b.state into v_project_id, v_state
  from public.branches b
  where b.id = p_branch_id
  for share;

  if not found or not public.is_project_member(v_project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if v_state in ('merged', 'closed') then
    raise exception 'branch_closed' using errcode = '55000';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'invalid_items' using errcode = '22023';
  end if;

  select r.* into v_request
  from public.merge_requests r
  where r.branch_id = p_branch_id and r.status in ('draft', 'open')
  for update;

  if found and v_request.status = 'draft' then
    with gone as (
      delete from public.merge_request_items i
      where i.merge_request_id = v_request.id and i.from_ai
      returning 1
    )
    select count(*)::int into v_replaced from gone;
  end if;

  return public.add_candidates_to_draft(p_branch_id, p_items) || jsonb_build_object('replaced', v_replaced);
end;
$$;

revoke execute on function public.redo_ai_draft(uuid, jsonb) from public, anon;
grant execute on function public.redo_ai_draft(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------
-- 4. 見本の項目の作成の記録の日時を、項目の作成日にそろえる（create_demo_project の最後に呼ぶ）
-- ---------------------------------------------------------------
create or replace function public.demo_align_history(p_project_id uuid)
returns void
language sql
volatile
set search_path = ''
as $$
  update public.main_history h
  set created_at = mi.created_at
  from public.main_items mi
  where h.project_id = p_project_id
    and mi.id = h.main_item_id
    and h.op = 'add'
    and h.merge_request_id is null
    and h.created_at > mi.created_at;
$$;

revoke execute on function public.demo_align_history(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------
-- 3. 見本：営業チームの商談（0026 と同じ中身で、雑談の行と「回答した日」だけ違う）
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
     || E'・田中「来週から一気に寒くなるそうですね」→ 佐藤「本当に。風邪に気をつけましょう」',
     v_now - interval '1 day');
end;
$$;

revoke execute on function public.demo_seed_sales(uuid, uuid, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------
-- 4. デモのプロジェクトを作る RPC：0023 と同じ中身で、見本を作ったあとに demo_align_history を呼ぶ所だけ違う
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

  -- 見本の項目の作成の記録の日時を、項目の作成日にそろえる（0027）
  perform public.demo_align_history(v_project_id);

  return v_project_id;
end;
$$;

revoke execute on function public.create_demo_project(text) from public, anon;
grant execute on function public.create_demo_project(text) to authenticated;
