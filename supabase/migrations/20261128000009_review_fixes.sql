-- branchchat：レビューの指摘への対応（第2周）
-- 既存の migration は書き換えず、ここで関数・トリガー・権限を上書きする。

-- ---------------------------------------------------------------
-- 指摘1：マージ依頼の項目は draft のときだけ足す・直す・消すができる
-- 0006 の check_merge_item_editable は open も許していたため、レビュー待ちの間に中身を差し替えられた。
-- 親の merge_requests の行を for share で読むので、open / merge / reject の RPC（for update）と順番に並ぶ。
--   ・RPC が先に行を押さえていれば、項目の変更は RPC の終わりを待ち、そのあとの状態（open など）で弾かれる
--   ・項目の変更が先なら、RPC はその変更のトランザクションの終わりを待つ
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
  -- 外部キーの連鎖（プロジェクト・ブランチを消したときの削除、main 項目や人を消したときの set null）は通す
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
  where r.id = v_merge_request_id
  for share;

  if found and v_status <> 'draft' then
    raise exception 'merge_request_locked' using errcode = '55000';
  end if;

  -- update で別のマージ依頼へ移すときは、移す前の親も見る
  if tg_op = 'UPDATE' and old.merge_request_id is distinct from new.merge_request_id then
    select r.status into v_status
    from public.merge_requests r
    where r.id = old.merge_request_id
    for share;
    if found and v_status <> 'draft' then
      raise exception 'merge_request_locked' using errcode = '55000';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  if new.op in ('update', 'close') and new.target_main_item_id is null then
    raise exception 'target_required' using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke execute on function public.check_merge_item_editable() from public, anon, authenticated;

-- ---------------------------------------------------------------
-- 指摘2：branches.state を手で merge_pending・merged にできない。open のマージ依頼があるあいだは状態を変えられない
-- discussing・stale・closed への手での変更は今までどおりできる。
-- マージ依頼の RPC（open / reject / merge）は、ブランチの状態を書く直前だけ
-- set_config('branchchat.allow_state', 'on', true) を立て、書き終えたらすぐ下ろす。
-- （この設定は PostgREST からは立てられない。/rpc で呼べるのは public の関数だけのため）
-- ---------------------------------------------------------------
create or replace function public.check_branch_state()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('branchchat.allow_state', true), '') = 'on' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.state in ('merge_pending', 'merged') then
      raise exception 'state_not_allowed' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.state is not distinct from old.state then
    return new;
  end if;

  if new.state in ('merge_pending', 'merged') then
    raise exception 'state_not_allowed' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.merge_requests r
    where r.branch_id = old.id and r.status = 'open'
  ) then
    raise exception 'merge_request_open' using errcode = '55000';
  end if;

  return new;
end;
$$;

revoke execute on function public.check_branch_state() from public, anon, authenticated;

create trigger branches_check_state
  before insert or update of state on public.branches
  for each row execute function public.check_branch_state();

-- 以下の 3 つの RPC は 0006 と同じ中身で、ブランチの状態を書く所だけ設定を立てる
-- （指摘3 以降は、このファイルの末尾に足していく）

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
  perform set_config('branchchat.allow_state', 'on', true);
  update public.branches set state = 'merge_pending' where id = v_request.branch_id;
  perform set_config('branchchat.allow_state', '', true);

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
  perform set_config('branchchat.allow_state', 'on', true);
  update public.branches set state = 'discussing'
  where id = v_request.branch_id and state = 'merge_pending';
  perform set_config('branchchat.allow_state', '', true);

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
-- 指摘3：AI の呼び出しの回数を記録する（お金がかかるので 1 人 1 日の上限を設ける）
-- Route Handler（lib/ai/handlers.ts）が AI を呼ぶ前に、今日（日本時間）の回数を数えてから 1 行入れる。
-- 失敗した呼び出しも 1 回と数える。直す・消すはできない（回数を減らせないように）。
-- project_id は、プロジェクトを消しても行が残るよう set null にする
-- （cascade だと、自分のプロジェクトで使ってから消せば回数を戻せてしまう）。
-- ---------------------------------------------------------------
create table public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  project_id uuid references public.projects (id) on delete set null,
  kind text not null check (kind in ('merge_draft', 'meeting_candidates')),
  created_at timestamptz not null default now()
);
create index ai_usage_user_id_created_at_idx on public.ai_usage (user_id, created_at);

alter table public.ai_usage enable row level security;

-- 読む・入れるだけ。入れるときに書ける列も絞る（created_at を昔にして数から外す、を防ぐ）
revoke all on public.ai_usage from anon, authenticated;
grant select on public.ai_usage to authenticated;
grant insert (user_id, project_id, kind) on public.ai_usage to authenticated;

create policy ai_usage_select on public.ai_usage
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy ai_usage_insert on public.ai_usage
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and project_id is not null
    and public.is_project_member(project_id)
  );


-- ---------------------------------------------------------------
-- 指摘6：議事録の取り込みを 1 つの RPC にする（ブランチ作成とメッセージの追加を 1 トランザクションで）
-- 途中で失敗すれば何も残らない（ブランチだけ残る・途中までのメッセージが残る、が起きない）。
-- created_at は 1 件ずつ 1 ミリ秒ずらして、p_chunks の順に並ぶようにする。
-- エラー：not_authenticated / not_found（メンバーでない）/ no_chunks / too_large / parent_not_in_project
--   タイトル・本文の長さは表の check（branches_title_check・messages_body_check）で弾く
-- ---------------------------------------------------------------
create or replace function public.import_meeting(
  p_project_id uuid,
  p_title text,
  p_parent_main_item_id uuid,
  p_chunks text[]
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_branch_id uuid;
  v_base timestamptz := clock_timestamp();
  v_count int := coalesce(array_length(p_chunks, 1), 0);
  v_total bigint;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if p_project_id is null or not public.is_project_member(p_project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if v_count = 0 then
    raise exception 'no_chunks' using errcode = '22023';
  end if;

  -- 画面の上限（20 万文字、1 通 1 万文字）に、分けたときの見出しの分の余裕を足した値
  select coalesce(sum(char_length(c)), 0) into v_total from unnest(p_chunks) as c;
  if v_count > 500 or v_total > 220000 then
    raise exception 'too_large' using errcode = '22023';
  end if;

  if p_parent_main_item_id is not null and not exists (
    select 1 from public.main_items mi
    where mi.id = p_parent_main_item_id and mi.project_id = p_project_id
  ) then
    raise exception 'parent_not_in_project' using errcode = '23514';
  end if;

  insert into public.branches (project_id, title, parent_main_item_id, origin, created_by)
  values (p_project_id, btrim(coalesce(p_title, '')), p_parent_main_item_id, 'meeting', v_uid)
  returning id into v_branch_id;

  for i in 1 .. v_count loop
    insert into public.messages (branch_id, user_id, body, created_at)
    values (v_branch_id, v_uid, p_chunks[i], v_base + (i - 1) * interval '1 millisecond');
  end loop;

  return v_branch_id;
end;
$$;

revoke execute on function public.import_meeting(uuid, text, uuid, text[]) from public, anon;
grant execute on function public.import_meeting(uuid, text, uuid, text[]) to authenticated;

-- ---------------------------------------------------------------
-- 指摘7：マージ済み・クローズのブランチでは、新しいマージ依頼を作れない（open にもできない）
-- ブランチの行を for share で読むので、ブランチをクローズする更新と順番に並ぶ。
-- エラー：branch_closed
-- ---------------------------------------------------------------
create or replace function public.check_merge_request_branch_open()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_state public.branch_state;
begin
  if tg_op = 'UPDATE' and not (new.status = 'open' and old.status is distinct from 'open') then
    return new;
  end if;

  select b.state into v_state
  from public.branches b
  where b.id = new.branch_id
  for share;

  if v_state in ('merged', 'closed') then
    raise exception 'branch_closed' using errcode = '55000';
  end if;

  return new;
end;
$$;

revoke execute on function public.check_merge_request_branch_open() from public, anon, authenticated;

create trigger merge_requests_branch_open
  before insert or update of status on public.merge_requests
  for each row execute function public.check_merge_request_branch_open();
