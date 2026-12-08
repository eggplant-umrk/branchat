-- branchchat：最後のレビューの指摘への対応
-- 既存の migration は書き換えず、ここで権限・関数・トリガーを上書き・追加する。

-- ---------------------------------------------------------------
-- 指摘1：main_items を画面から直接 UPDATE できないようにする
-- 中身（タイトル・本文・種類など）を変えるのはマージ依頼の RPC（merge_merge_request）だけ、
-- ボールを持つ人・見直し日・状態は quick_update_main_item だけ（どちらも security definer で、
-- 変更を main_history に残す）。0004 で渡した列の UPDATE 権限をすべて外す。
-- （ユーザーの削除の on delete set null は外部キーの動きなので、この権限が無くても動く）
-- ---------------------------------------------------------------
revoke update on public.main_items from authenticated;

-- ---------------------------------------------------------------
-- 指摘2：main_items に直接入れるときの列を絞り、担当・ボールを確かめ、履歴を残す
-- 画面（components/project/MainItemForm.tsx）が送るのは
--   project_id, kind, title, body, assignee_id, due_date, ball_holder_id, next_review_date
-- だけ。status・source_branch_id・source_message_id・created_at・updated_at は入れられない
-- （id はテストなどで決めた値を入れられるよう残す。主キーなので既存の行は上書きできない）。
-- ---------------------------------------------------------------
revoke insert on public.main_items from authenticated;
grant insert (
  id, project_id, kind, title, body, assignee_id, due_date, ball_holder_id, next_review_date
) on public.main_items to authenticated;

-- 担当・ボールを持つ人は、このプロジェクトのメンバーだけ（マージの RPC と同じ確かめ。エラーも同じ person_not_member）
create or replace function public.check_main_item_people()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (new.assignee_id is not null and not exists (
        select 1 from public.project_members m
        where m.project_id = new.project_id and m.user_id = new.assignee_id))
     or (new.ball_holder_id is not null and not exists (
        select 1 from public.project_members m
        where m.project_id = new.project_id and m.user_id = new.ball_holder_id)) then
    raise exception 'person_not_member' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke execute on function public.check_main_item_people() from public, anon, authenticated;

create trigger main_items_check_people
  before insert on public.main_items
  for each row execute function public.check_main_item_people();

-- 作ったときに main_history（op = add、manual = true、changed_by = 作った人）を残す。
-- マージの RPC は自分で履歴（manual = false、merge_request_id 付き）を書くので、
-- RPC が branchchat.merge_insert を立てているあいだは書かない（二重にしない）。
create or replace function public.log_main_item_added()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('branchchat.merge_insert', true), '') = 'on' then
    return null;
  end if;

  insert into public.main_history (project_id, main_item_id, merge_request_id, op, before, after, manual, changed_by)
  values (new.project_id, new.id, null, 'add', null, to_jsonb(new), true, (select auth.uid()));
  return null;
end;
$$;

revoke execute on function public.log_main_item_added() from public, anon, authenticated;

create trigger main_items_log_added
  after insert on public.main_items
  for each row execute function public.log_main_item_added();

-- マージの RPC：0009 と同じ中身で、項目を足す insert の前後で branchchat.merge_insert を立てる所だけ違う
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
-- 指摘3：messages・branches に直接入れるときの列を絞る
-- 画面が送っている列
--   messages：branch_id, body（components/branch/useBranchMessages.ts）
--   branches：project_id, title, parent_main_item_id, created_by（components/project/CreateBranchForm.tsx）
-- created_at・last_message_at・state・origin・user_id は入れられない（既定値とトリガーが入れる）。
-- messages.user_id は既定の auth.uid() が入る（ポリシーでも本人かを確かめている）。
-- id はテストなどで決めた値を入れられるよう残す。
-- 議事録の取り込み（import_meeting）などの security definer の RPC は関数の持ち主の権限で動くので、影響しない。
-- ---------------------------------------------------------------
revoke insert on public.messages from authenticated;
grant insert (id, branch_id, body) on public.messages to authenticated;

revoke insert on public.branches from authenticated;
grant insert (id, project_id, title, parent_main_item_id, created_by) on public.branches to authenticated;

-- ---------------------------------------------------------------
-- 指摘6：updated_at は、中身の列が変わったときだけ進める
-- 今までは UPDATE のたびに now() にしていたので、ユーザーの削除で担当・ボールが on delete set null に
-- なっただけでも「前回から更新された項目」に出ていた。
-- 中身の列：種類・タイトル・本文・期日・見直し日・状態・担当・ボールを持つ人。
-- ただし担当・ボールが null になったのが、その人（profiles の行）が消えたためなら、更新とみなさない。
-- 出どころ（source_branch_id・source_message_id）の set null（ブランチ・メッセージの削除）も更新とみなさない。
-- 中身が変わらないときは、渡された updated_at をそのまま使う（authenticated は UPDATE できないので、
-- 書き換えられるのは RPC とデータベースの管理者だけ）。
-- profiles を RLS に関係なく見るため security definer にする。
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
  if (new.kind, new.title, new.body, new.due_date, new.next_review_date, new.status)
     is distinct from (old.kind, old.title, old.body, old.due_date, old.next_review_date, old.status) then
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
