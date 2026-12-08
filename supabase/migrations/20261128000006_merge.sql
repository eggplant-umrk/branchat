-- branchchat：マージ依頼（担当A）
-- 流れ：draft（項目を足す・直す・消す）→ open（レビュー待ち）→ merged（main に反映）／rejected（却下）
-- 状態を変えるのは下の RPC だけ。画面から merge_requests の列を直接は書き換えられない。
--
-- RPC
--   open_merge_request(p_merge_request_id)   draft → open（メンバー）。ブランチは merge_pending
--   reject_merge_request(p_merge_request_id) draft / open → rejected（owner）。ブランチは discussing に戻す
--   merge_merge_request(p_merge_request_id)  open → merged（owner）。項目を main_items に反映し、main_history に残す
-- エラー（短いコード）
--   not_authenticated / not_found / not_owner / not_draft / not_open / no_items
--   target_missing / target_not_in_project / source_not_in_branch / person_not_member / merge_request_locked
--   ※ メンバーでない人には、マージ依頼があるかどうかも見せないため not_found を返す

-- ---------------------------------------------------------------
-- merge_requests：直接書けるのは「作る」だけ。状態・merged_by・merged_at は RPC が書く
-- ---------------------------------------------------------------
revoke update on public.merge_requests from authenticated;

-- insert も列を絞る（status = 'merged' や merged_by を入れて作れないようにする）
revoke insert on public.merge_requests from authenticated;
grant insert (id, branch_id, created_by) on public.merge_requests to authenticated;

-- 1 つのブランチに、進行中（draft / open）のマージ依頼は 1 つだけ
create unique index merge_requests_one_active_per_branch
  on public.merge_requests (branch_id)
  where status in ('draft', 'open');

-- ---------------------------------------------------------------
-- merge_request_items：マージ済み・却下済みのマージ依頼の項目は、足す・直す・消すができない
-- ---------------------------------------------------------------
create or replace function public.check_merge_item_editable()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_merge_request_id uuid;
  v_status public.merge_request_status;
begin
  -- 外部キーの連鎖（プロジェクト・ブランチを消したときの削除、main 項目や人を消したときの set null）は通す。
  -- 連鎖は外部キーのトリガーの中から来るので、深さが 2 以上になる
  if pg_trigger_depth() > 1 then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    v_merge_request_id := old.merge_request_id;
  else
    v_merge_request_id := new.merge_request_id;
  end if;

  select r.status into v_status
  from public.merge_requests r
  where r.id = v_merge_request_id;

  if found and v_status not in ('draft', 'open') then
    raise exception 'merge_request_locked' using errcode = '55000';
  end if;

  -- update で別のマージ依頼へ移すときは、移す前の親も見る
  if tg_op = 'UPDATE' and old.merge_request_id is distinct from new.merge_request_id then
    select r.status into v_status from public.merge_requests r where r.id = old.merge_request_id;
    if found and v_status not in ('draft', 'open') then
      raise exception 'merge_request_locked' using errcode = '55000';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  -- update / close は対象の項目が要る（表の check から移した。下の説明を参照）
  if new.op in ('update', 'close') and new.target_main_item_id is null then
    raise exception 'target_required' using errcode = '23514';
  end if;

  return new;
end;
$$;

-- 表の check は「update / close は対象が要る」を含んでいたため、
-- 対象の main 項目を消したとき（外部キーの set null）に check に引っかかり、
-- main 項目もプロジェクトも消せなくなっていた。check は add の条件だけにし、
-- 「対象が要る」は上のトリガー（画面からの insert / update のときだけ）で確かめる。
-- 対象が消えた update / close の項目は、マージのときに target_missing になる。
alter table public.merge_request_items drop constraint merge_request_items_check;
alter table public.merge_request_items add constraint merge_request_items_check check (
  (op = 'add' and kind is not null and title is not null)
  or op in ('update', 'close')
);

revoke execute on function public.check_merge_item_editable() from public, anon, authenticated;

create trigger merge_request_items_editable
  before insert or update or delete on public.merge_request_items
  for each row execute function public.check_merge_item_editable();

-- ---------------------------------------------------------------
-- RPC：draft → open（メンバーなら可）
-- ---------------------------------------------------------------
create or replace function public.open_merge_request(p_merge_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.merge_requests%rowtype;
  v_project_id uuid;
begin
  if (select auth.uid()) is null then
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

  if v_request.status <> 'draft' then
    raise exception 'not_draft' using errcode = '55000';
  end if;

  if not exists (select 1 from public.merge_request_items i where i.merge_request_id = p_merge_request_id) then
    raise exception 'no_items' using errcode = '55000';
  end if;

  update public.merge_requests set status = 'open' where id = p_merge_request_id;
  update public.branches set state = 'merge_pending' where id = v_request.branch_id;

  return jsonb_build_object('id', p_merge_request_id, 'status', 'open');
end;
$$;

-- ---------------------------------------------------------------
-- RPC：却下（owner だけ。draft / open → rejected）
-- ---------------------------------------------------------------
create or replace function public.reject_merge_request(p_merge_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.merge_requests%rowtype;
  v_project_id uuid;
begin
  if (select auth.uid()) is null then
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

  update public.merge_requests set status = 'rejected' where id = p_merge_request_id;
  update public.branches set state = 'discussing'
  where id = v_request.branch_id and state = 'merge_pending';

  return jsonb_build_object('id', p_merge_request_id, 'status', 'rejected');
end;
$$;

-- ---------------------------------------------------------------
-- RPC：マージ（owner だけ。open → merged）
-- 1 回の呼び出し = 1 トランザクション。途中でエラーになれば何も反映されない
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
      insert into public.main_items (
        project_id, kind, title, body, assignee_id, due_date, ball_holder_id, next_review_date,
        status, source_branch_id, source_message_id
      ) values (
        v_project_id, v_item.kind, v_item.title, coalesce(v_item.body, ''), v_item.assignee_id,
        v_item.due_date, v_item.ball_holder_id, v_item.next_review_date,
        'open', v_request.branch_id, v_source_message_id
      )
      returning * into v_after;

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
        update public.main_items mi set status = 'done'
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

  update public.branches set state = 'merged' where id = v_request.branch_id;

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
-- 実行権限：ログインした人だけ
-- ---------------------------------------------------------------
revoke execute on function public.open_merge_request(uuid) from public, anon;
revoke execute on function public.reject_merge_request(uuid) from public, anon;
revoke execute on function public.merge_merge_request(uuid) from public, anon;
grant execute on function public.open_merge_request(uuid) to authenticated;
grant execute on function public.reject_merge_request(uuid) to authenticated;
grant execute on function public.merge_merge_request(uuid) to authenticated;
