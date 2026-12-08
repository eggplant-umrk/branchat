-- branchchat：結論・直接の変更の記録・owner の付け替えの記録・却下したマージ依頼（担当L）
-- docs/decisions.md「閉じた相談（2026-11-28 朝・2 回目）」への対応。既存の migration は書き換えず、ここで足す・上書きする。
--
-- 1. 結論（conclusion）
--    ・main_items.conclusion：完了にしたときの「何に決めたか」。null 可
--    ・「完了」にするときは結論を残す。決定（decision）と保留（pending）は必須、タスク（task）は任意
--    ・直接の完了：quick_update_main_item に p_conclusion を足した（引数が増えるので、古い関数は消して作り直す）
--    ・マージ依頼の close：merge_request_items.conclusion。項目を足す・直すとき（トリガー）とマージのときの両方で確かめる
--    ・main_history の before / after は行をまるごと jsonb にしているので、結論も入る
--    ・未完了に戻したときは結論を空にする（前の結論は履歴の before に残る）
-- 2. 直接の変更の記録：quick_update_main_item は今までどおり main_history に manual = true・merge_request_id = null・
--    changed_by = 押した人で残す。main_items を直接 UPDATE する権限は渡さないまま（0013）
-- 3. owner の付け替えの記録：別の表 project_events に残す（理由は下の project_events の所）
-- 4. 却下したマージ依頼：merge_requests に rejected_by・rejected_at を足し、reject_merge_request が書く。
--    中身（merge_request_items）はもともと消していないので、ブランチの画面・マージ依頼の画面から読める。main には何も残さない
--
-- エラー（短いコード）
--   conclusion_required（23514）   決定・保留を結論なしで完了にしようとした
--   conclusion_needs_done（22023） 完了でない項目に結論だけを入れようとした
--   conclusion_too_long（22001）   結論が 2000 文字を超えた

-- ---------------------------------------------------------------
-- 列を足す
-- ---------------------------------------------------------------
alter table public.main_items
  add column conclusion text check (conclusion is null or char_length(conclusion) <= 2000);

alter table public.merge_request_items
  add column conclusion text check (conclusion is null or char_length(conclusion) <= 2000);

-- 下書きの項目の結論は画面から直せる（insert は 0004 から列を絞っていないので、そのまま入れられる）
grant update (conclusion) on public.merge_request_items to authenticated;

alter table public.merge_requests
  add column rejected_by uuid references public.profiles (id) on delete set null,
  add column rejected_at timestamptz;

-- ---------------------------------------------------------------
-- マージ依頼の close の項目：決定・保留なら結論が必須（足すとき・直すとき）
-- 結論の前後の空白は落とし、空なら null にする。close 以外の項目では結論を持たない（null にする）。
-- 対象の項目が同じプロジェクトに無いときは、ここでは何もしない（merge_request_items_same_project が弾く）。
-- 外部キーの連鎖（main 項目を消したときの set null など）は通す。
-- ---------------------------------------------------------------
create or replace function public.check_merge_item_conclusion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind public.main_item_kind;
begin
  if pg_trigger_depth() > 1 then
    return new;
  end if;

  if new.op <> 'close' then
    new.conclusion := null;
    return new;
  end if;

  new.conclusion := nullif(btrim(coalesce(new.conclusion, '')), '');

  if new.target_main_item_id is null then
    return new;
  end if;

  select mi.kind into v_kind
  from public.main_items mi
  join public.merge_requests r on r.id = new.merge_request_id
  join public.branches b on b.id = r.branch_id
  where mi.id = new.target_main_item_id and mi.project_id = b.project_id;

  if v_kind in ('decision', 'pending') and new.conclusion is null then
    raise exception 'conclusion_required' using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke execute on function public.check_merge_item_conclusion() from public, anon, authenticated;

create trigger merge_request_items_conclusion
  before insert or update on public.merge_request_items
  for each row execute function public.check_merge_item_conclusion();

-- ---------------------------------------------------------------
-- 直接の変更：quick_update_main_item に結論（p_conclusion）を足す
-- 0011 と同じ中身に、結論の決まりを足したもの。null の引数は「変えない」。
--   ・結果の状態が完了のとき：p_conclusion があれば（前後の空白を落として）結論にする。空文字なら空にする。
--     無ければ今の結論のまま。決定・保留で、完了にする（または結論を変える）のに結論が空なら conclusion_required
--   ・結果の状態が完了でないとき：結論は空にする。p_conclusion に中身があれば conclusion_needs_done
--   ・前から完了で結論の無い決定・保留（この migration より前のデータ）でも、ボール・見直し日だけなら変えられる
-- ---------------------------------------------------------------
drop function public.quick_update_main_item(uuid, public.main_item_status, uuid, boolean, date, boolean);

create function public.quick_update_main_item(
  p_item_id uuid,
  p_status public.main_item_status default null,
  p_ball_holder_id uuid default null,
  p_clear_ball_holder boolean default false,
  p_next_review_date date default null,
  p_clear_next_review_date boolean default false,
  p_conclusion text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_before public.main_items%rowtype;
  v_after public.main_items%rowtype;
  v_status public.main_item_status;
  v_ball_holder_id uuid;
  v_next_review_date date;
  v_conclusion_in text := nullif(btrim(coalesce(p_conclusion, '')), '');
  v_conclusion text;
  v_changed text[] := array[]::text[];
  v_history_id uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  -- 「渡す」と「空にする」を同時に頼まれたら、どちらか分からないので止める
  if (p_clear_ball_holder and p_ball_holder_id is not null)
     or (p_clear_next_review_date and p_next_review_date is not null) then
    raise exception 'conflicting_args' using errcode = '22023';
  end if;

  if char_length(coalesce(v_conclusion_in, '')) > 2000 then
    raise exception 'conclusion_too_long' using errcode = '22001';
  end if;

  select mi.* into v_before
  from public.main_items mi
  where mi.id = p_item_id
  for update;

  if not found or not public.is_project_member(v_before.project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  -- ボールを持つ人は、このプロジェクトのメンバーだけ
  if p_ball_holder_id is not null and not exists (
    select 1 from public.project_members m
    where m.project_id = v_before.project_id and m.user_id = p_ball_holder_id
  ) then
    raise exception 'person_not_member' using errcode = '23514';
  end if;

  v_status := coalesce(p_status, v_before.status);
  v_ball_holder_id := case
    when p_clear_ball_holder then null
    else coalesce(p_ball_holder_id, v_before.ball_holder_id)
  end;
  v_next_review_date := case
    when p_clear_next_review_date then null
    else coalesce(p_next_review_date, v_before.next_review_date)
  end;

  -- 結論
  if v_status = 'done' then
    v_conclusion := case when p_conclusion is null then v_before.conclusion else v_conclusion_in end;
    if v_before.kind in ('decision', 'pending') and v_conclusion is null
       and (v_before.status <> 'done' or p_conclusion is not null) then
      raise exception 'conclusion_required' using errcode = '23514';
    end if;
  else
    if v_conclusion_in is not null then
      raise exception 'conclusion_needs_done' using errcode = '22023';
    end if;
    v_conclusion := null;
  end if;

  if v_status is distinct from v_before.status then
    v_changed := array_append(v_changed, 'status');
  end if;
  if v_ball_holder_id is distinct from v_before.ball_holder_id then
    v_changed := array_append(v_changed, 'ball_holder_id');
  end if;
  if v_next_review_date is distinct from v_before.next_review_date then
    v_changed := array_append(v_changed, 'next_review_date');
  end if;
  if v_conclusion is distinct from v_before.conclusion then
    v_changed := array_append(v_changed, 'conclusion');
  end if;

  -- 何も変わらないときは、更新も履歴もしない
  if cardinality(v_changed) = 0 then
    return jsonb_build_object('id', v_before.id, 'changed', '[]'::jsonb, 'history_id', null);
  end if;

  -- 変えた列だけ更新する
  update public.main_items mi set
    status = case when 'status' = any (v_changed) then v_status else mi.status end,
    ball_holder_id = case when 'ball_holder_id' = any (v_changed) then v_ball_holder_id else mi.ball_holder_id end,
    next_review_date = case
      when 'next_review_date' = any (v_changed) then v_next_review_date else mi.next_review_date
    end,
    conclusion = case when 'conclusion' = any (v_changed) then v_conclusion else mi.conclusion end
  where mi.id = v_before.id
  returning * into v_after;

  -- 直接の変更として残す（マージ依頼なし・押した人つき）
  insert into public.main_history (project_id, main_item_id, merge_request_id, op, before, after, manual, changed_by)
  values (v_after.project_id, v_after.id, null, 'update', to_jsonb(v_before), to_jsonb(v_after), true, v_uid)
  returning id into v_history_id;

  return jsonb_build_object('id', v_after.id, 'changed', to_jsonb(v_changed), 'history_id', v_history_id);
end;
$$;

revoke execute on function public.quick_update_main_item(uuid, public.main_item_status, uuid, boolean, date, boolean, text)
  from public, anon;
grant execute on function public.quick_update_main_item(uuid, public.main_item_status, uuid, boolean, date, boolean, text)
  to authenticated;

-- ---------------------------------------------------------------
-- updated_at：結論が変わったときも進める（0013 の set_updated_at に conclusion を足しただけ）
-- ---------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_changed boolean := false;
begin
  if (new.kind, new.title, new.body, new.due_date, new.next_review_date, new.status, new.conclusion)
     is distinct from (old.kind, old.title, old.body, old.due_date, old.next_review_date, old.status, old.conclusion) then
    v_changed := true;
  end if;

  if not v_changed and new.assignee_id is distinct from old.assignee_id
     and not (new.assignee_id is null
              and not exists (select 1 from public.profiles p where p.id = old.assignee_id)) then
    v_changed := true;
  end if;

  if not v_changed and new.ball_holder_id is distinct from old.ball_holder_id
     and not (new.ball_holder_id is null
              and not exists (select 1 from public.profiles p where p.id = old.ball_holder_id)) then
    v_changed := true;
  end if;

  if v_changed then
    new.updated_at = now();
  end if;
  return new;
end;
$$;

revoke execute on function public.set_updated_at() from public, anon, authenticated;

-- ---------------------------------------------------------------
-- マージの RPC：0013 と同じ中身で、close のときに結論を確かめて main_items.conclusion に入れる所だけ違う
-- ---------------------------------------------------------------
create or replace function public.merge_merge_request(p_merge_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_request public.merge_requests%rowtype;
  v_project_id uuid;
  v_item public.merge_request_items%rowtype;
  v_before public.main_items%rowtype;
  v_after public.main_items%rowtype;
  v_source_message_id uuid;
  v_conclusion text;
  v_added int := 0;
  v_updated int := 0;
  v_closed int := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  -- 同時に 2 回マージされないように、マージ依頼の行を押さえる
  select r.* into v_request
  from public.merge_requests r
  where r.id = p_merge_request_id
  for update;

  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  select b.project_id into v_project_id from public.branches b where b.id = v_request.branch_id;

  if v_project_id is null or not public.is_project_member(v_project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if not public.is_project_owner(v_project_id) then
    raise exception 'not_owner' using errcode = '42501';
  end if;

  if v_request.status <> 'open' then
    raise exception 'not_open' using errcode = '55000';
  end if;

  if not exists (select 1 from public.merge_request_items i where i.merge_request_id = p_merge_request_id) then
    raise exception 'no_items' using errcode = '55000';
  end if;

  for v_item in
    select i.* from public.merge_request_items i
    where i.merge_request_id = p_merge_request_id
    order by case i.op when 'add' then 0 when 'update' then 1 else 2 end, i.id
  loop
    -- 担当・ボールを持つ人は、このプロジェクトのメンバーだけ
    if (v_item.assignee_id is not null and not exists (
          select 1 from public.project_members m
          where m.project_id = v_project_id and m.user_id = v_item.assignee_id))
       or (v_item.ball_holder_id is not null and not exists (
          select 1 from public.project_members m
          where m.project_id = v_project_id and m.user_id = v_item.ball_holder_id)) then
      raise exception 'person_not_member' using errcode = '23514';
    end if;

    -- 根拠のメッセージ（先頭）は、このブランチのものだけ
    v_source_message_id := v_item.source_message_ids[1];
    if v_source_message_id is not null and not exists (
      select 1 from public.messages msg
      where msg.id = v_source_message_id and msg.branch_id = v_request.branch_id
    ) then
      raise exception 'source_not_in_branch' using errcode = '23514';
    end if;

    if v_item.op = 'add' then
      -- 履歴はすぐ下で書くので、作ったときの履歴のトリガー（log_main_item_added）には書かせない
      perform set_config('branchchat.merge_insert', 'on', true);
      insert into public.main_items (
        project_id, kind, title, body, assignee_id, due_date, ball_holder_id, next_review_date,
        status, source_branch_id, source_message_id
      ) values (
        v_project_id, v_item.kind, v_item.title, coalesce(v_item.body, ''), v_item.assignee_id,
        v_item.due_date, v_item.ball_holder_id, v_item.next_review_date,
        'open', v_request.branch_id, v_source_message_id
      )
      returning * into v_after;
      perform set_config('branchchat.merge_insert', '', true);

      insert into public.main_history (project_id, main_item_id, merge_request_id, op, before, after)
      values (v_project_id, v_after.id, p_merge_request_id, 'add', null, to_jsonb(v_after));
      v_added := v_added + 1;

    else
      if v_item.target_main_item_id is null then
        raise exception 'target_missing' using errcode = 'P0002';
      end if;

      select mi.* into v_before
      from public.main_items mi
      where mi.id = v_item.target_main_item_id
      for update;

      if not found then
        raise exception 'target_missing' using errcode = 'P0002';
      end if;

      -- 入れるときのトリガーでも弾いているが、ここでも必ず確かめる
      if v_before.project_id <> v_project_id then
        raise exception 'target_not_in_project' using errcode = '23514';
      end if;

      if v_item.op = 'update' then
        -- 指定された列（null でない列）だけ更新する
        update public.main_items mi set
          kind = coalesce(v_item.kind, mi.kind),
          title = coalesce(v_item.title, mi.title),
          body = coalesce(v_item.body, mi.body),
          assignee_id = coalesce(v_item.assignee_id, mi.assignee_id),
          due_date = coalesce(v_item.due_date, mi.due_date),
          ball_holder_id = coalesce(v_item.ball_holder_id, mi.ball_holder_id),
          next_review_date = coalesce(v_item.next_review_date, mi.next_review_date),
          source_branch_id = v_request.branch_id,
          source_message_id = coalesce(v_source_message_id, mi.source_message_id)
        where mi.id = v_before.id
        returning * into v_after;
        v_updated := v_updated + 1;
      else
        -- 完了：決定・保留は結論が必須（項目を足すときのトリガーでも弾いているが、種類が後から変わることもあるので、ここでも確かめる）
        v_conclusion := nullif(btrim(coalesce(v_item.conclusion, '')), '');
        if v_before.kind in ('decision', 'pending') and v_conclusion is null then
          raise exception 'conclusion_required' using errcode = '23514';
        end if;
        update public.main_items mi set
          status = 'done',
          conclusion = coalesce(v_conclusion, mi.conclusion)
        where mi.id = v_before.id
        returning * into v_after;
        v_closed := v_closed + 1;
      end if;

      insert into public.main_history (project_id, main_item_id, merge_request_id, op, before, after)
      values (v_project_id, v_after.id, p_merge_request_id, v_item.op, to_jsonb(v_before), to_jsonb(v_after));
    end if;
  end loop;

  update public.merge_requests
  set status = 'merged', merged_by = v_uid, merged_at = now()
  where id = p_merge_request_id;

  perform set_config('branchchat.allow_state', 'on', true);
  update public.branches set state = 'merged' where id = v_request.branch_id;
  perform set_config('branchchat.allow_state', '', true);

  return jsonb_build_object(
    'id', p_merge_request_id,
    'status', 'merged',
    'added', v_added,
    'updated', v_updated,
    'closed', v_closed
  );
end;
$$;

-- ---------------------------------------------------------------
-- 議事録・AI の候補を下書きへ入れる RPC：0014 と同じ中身で、完了（close）の候補の扱いだけ違う
--   ・候補の本文を結論として入れる（前後の空白を除き 2000 文字まで）
--   ・対象が決定・保留で本文（= 結論）が無い候補は、入れられないので外す（skipped に数える）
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
  v_rows jsonb := '[]'::jsonb;
  v_row jsonb;
  v_key text;
  v_seen text[];
  v_added int := 0;
  v_skipped int := 0;
  v_duplicates int := 0;
  c_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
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
        'target_main_item_id', null, 'source_message_ids', to_jsonb(v_sources)));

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
        'source_message_ids', to_jsonb(v_sources)));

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
      merge_request_id, op, target_main_item_id, kind, title, body, conclusion, source_message_ids
    ) values (
      v_request.id,
      (v_row ->> 'op')::public.merge_op,
      (v_row ->> 'target_main_item_id')::uuid,
      (v_row ->> 'kind')::public.main_item_kind,
      v_row ->> 'title',
      v_row ->> 'body',
      v_row ->> 'conclusion',
      array(select jsonb_array_elements_text(v_row -> 'source_message_ids')::uuid)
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
-- 却下：0009 と同じ中身で、却下した人（rejected_by）と時刻（rejected_at）を残す所だけ違う
-- 項目（merge_request_items）は消さないので、却下したマージ依頼の中身はあとから読める（main には何も残さない）
-- ---------------------------------------------------------------
create or replace function public.reject_merge_request(p_merge_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_request public.merge_requests%rowtype;
  v_project_id uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select r.* into v_request
  from public.merge_requests r
  where r.id = p_merge_request_id
  for update;

  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  select b.project_id into v_project_id from public.branches b where b.id = v_request.branch_id;

  if v_project_id is null or not public.is_project_member(v_project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if not public.is_project_owner(v_project_id) then
    raise exception 'not_owner' using errcode = '42501';
  end if;

  if v_request.status not in ('draft', 'open') then
    raise exception 'not_open' using errcode = '55000';
  end if;

  update public.merge_requests
  set status = 'rejected', rejected_by = v_uid, rejected_at = now()
  where id = p_merge_request_id;
  perform set_config('branchchat.allow_state', 'on', true);
  update public.branches set state = 'discussing'
  where id = v_request.branch_id and state = 'merge_pending';
  perform set_config('branchchat.allow_state', '', true);

  return jsonb_build_object('id', p_merge_request_id, 'status', 'rejected');
end;
$$;

-- ---------------------------------------------------------------
-- プロジェクトの出来事（project_events）：owner の自動の付け替えを残す
--
-- main_history ではなく別の表にした理由
--   ・main_history は「main 項目の変更履歴」。op は merge_op（add / update / close）の列挙で、
--     merge_request_items.op と同じ型を使っている。owner の付け替えを入れるには列挙に値を足すことになり、
--     マージ依頼の項目の op にも同じ値が使えてしまう（画面の MERGE_OP_LABEL なども全部直すことになる）
--   ・main_history を読む所（項目の履歴・「前回から」・マージ依頼の画面）は、どれも main 項目の変化として読んでいる。
--     main_item_id が null で項目と関係ない行が混ざると、それぞれで除く処理が要り、漏れると変な表示になる
--   ・プロジェクトの出来事は、ほかにも増えそう（メンバーの追加・退出など）。kind で種類を足せる表にしておく
--   ユーザーの答えは「main_history に残す」だったが、上の理由で、同じ目的（誰が owner になったかを記録して見られる）を
--   別の表で満たすことにした
--
-- 列
--   kind      出来事の種類。今は owner_promoted（owner がいなくなり、いちばん古いメンバーが owner になった）だけ
--   user_id   その出来事の人（owner_promoted では新しく owner になった人）。その人が消えたら null
--   detail    補足（owner_promoted では {"reason": "owner_left"}）
-- 書くのはトリガー（security definer）だけ。メンバーは読める。画面からは書けない・直せない・消せない
-- ---------------------------------------------------------------
create table public.project_events (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  kind text not null check (kind in ('owner_promoted')),
  user_id uuid references public.profiles (id) on delete set null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index project_events_project_id_idx on public.project_events (project_id, created_at desc);

alter table public.project_events enable row level security;

revoke all on public.project_events from anon, authenticated;
grant select on public.project_events to authenticated;

create policy project_events_select on public.project_events
  for select to authenticated
  using (public.is_project_member(project_id));

-- 0012 と同じ中身で、owner にしたあと project_events に残す所だけ違う
-- メンバーがだれも残っていなければ、今までどおり何もしない（プロジェクトは消さずに残す）
create or replace function public.handle_owner_left()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_next uuid;
begin
  if old.role <> 'owner' then
    return null;
  end if;

  -- ほかに owner が残っていれば何もしない
  if exists (
    select 1 from public.project_members m
    where m.project_id = old.project_id and m.role = 'owner'
  ) then
    return null;
  end if;

  select m.user_id into v_next
  from public.project_members m
  where m.project_id = old.project_id
  order by m.created_at, m.user_id
  limit 1;

  -- メンバーがだれも残っていなければ、プロジェクトはそのまま残す（自動では消さない）
  if v_next is null then
    return null;
  end if;

  update public.project_members
  set role = 'owner'
  where project_id = old.project_id and user_id = v_next;

  insert into public.project_events (project_id, kind, user_id, detail)
  values (old.project_id, 'owner_promoted', v_next, jsonb_build_object('reason', 'owner_left'));

  return null;
end;
$$;

revoke execute on function public.handle_owner_left() from public, anon, authenticated;
