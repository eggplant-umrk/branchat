-- branchchat：発言から「決まったことにする」近道と、中身の変わらない「変える」を断る（担当G、2026-11-28）
--
-- 1. 発言から決まったことにする（decide_from_message）
--    話し合いの発言 1 つから、反映のお願いを通さずに決まったことの項目を 1 つ作る。管理する人（owner）だけ。
--    ・新しく足す：main_items に 1 行。source_branch_id・source_message_id に話し合いと発言を入れる
--      （反映のお願いを通ったときと同じ列なので、項目の画面の「出どころ」から話し合いへ戻れる）
--    ・前の項目を置き換える：同じプロジェクトのまだ終わっていない（open）項目を「置き換え済み」（superseded）にする。
--      新しい項目の replaces_item_id に前の項目を入れる。前の項目からは replaces_item_id = 前の項目 の行を引けば
--      「どれに置き換わったか」が分かる（同じことを 2 か所に持たない）
--    ・変わった記録（main_history）：manual = true、changed_by = 押した人、source_message_id = もとの発言。
--      新しい項目には op = add（after.replaces_item_id で置き換えかどうかが分かる）、
--      置き換えられた項目には op = close（after.status = superseded）を残す
--    ・同じ発言は 2 回載せられない：main_history の (source_message_id) に op = add の行で一意の索引
--      （同時に 2 回押されても索引が止める）
-- 2. 中身の変わらない「変える」を断る
--    ・反映のお願いの項目：「変える」（update）なのに変える中身（種類・題名・本文・担当・期限・ボール・見直し日）が
--      1 つも無い行は入れられない（トリガー）
--    ・反映するとき：今の項目と比べて何も変わらない「変える」があれば、反映を止める（merge_merge_request）
--
-- エラー（短いコード）
--   not_authenticated（28000）／not_found（P0002：メンバーでない人にも、発言があるかどうかを見せない）
--   not_owner（42501）           管理する人でない
--   title_required（23514）      題名が空
--   title_too_long（22001）      題名が 200 文字を超えた
--   already_decided（23505）     この発言はもう決まったことに載っている
--   target_missing（P0002）／target_not_in_project（23514）／target_not_open（55000） 置き換える項目の問題
--   update_no_change（22023）    中身の変わらない「変える」

-- ---------------------------------------------------------------
-- 列と索引
-- ---------------------------------------------------------------
-- 置き換えた前の項目（同じプロジェクトのものだけ。前の項目が消えたら、ここだけ外す）
alter table public.main_items
  add column replaces_item_id uuid,
  add constraint main_items_replaces_item_fkey
    foreign key (replaces_item_id, project_id)
    references public.main_items (id, project_id)
    on delete set null (replaces_item_id);
create index main_items_replaces_item_id_idx on public.main_items (replaces_item_id)
  where replaces_item_id is not null;

-- どの発言から載せたか（発言から決まったことにしたときだけ入る。反映のお願いからの記録は merge_request_id で追う）
alter table public.main_history
  add column source_message_id uuid references public.messages (id) on delete set null;
create unique index main_history_decided_message_once
  on public.main_history (source_message_id)
  where source_message_id is not null and op = 'add';

-- main_items の insert は 0013 で列ごとの権限に絞ってあるので、replaces_item_id は画面から直接は入れられない。
-- main_history は今までどおり読むだけ（書くのは security definer の RPC とトリガーだけ）。

-- ---------------------------------------------------------------
-- 1. 発言から決まったことにする
-- ---------------------------------------------------------------
create or replace function public.decide_from_message(
  p_message_id uuid,
  p_title text,
  p_kind public.main_item_kind default 'decision',
  p_body text default '',
  p_replace_item_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_branch_id uuid;
  v_project_id uuid;
  v_title text := btrim(coalesce(p_title, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_old_before public.main_items%rowtype;
  v_old_after public.main_items%rowtype;
  v_new public.main_items%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select msg.branch_id, b.project_id into v_branch_id, v_project_id
  from public.messages msg
  join public.branches b on b.id = msg.branch_id
  where msg.id = p_message_id;

  if v_project_id is null or not public.is_project_member(v_project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if not public.is_project_owner(v_project_id) then
    raise exception 'not_owner' using errcode = '42501';
  end if;

  if v_title = '' then
    raise exception 'title_required' using errcode = '23514';
  end if;
  if char_length(v_title) > 200 then
    raise exception 'title_too_long' using errcode = '22001';
  end if;

  if exists (
    select 1 from public.main_history h
    where h.source_message_id = p_message_id and h.op = 'add'
  ) then
    raise exception 'already_decided' using errcode = '23505';
  end if;

  -- 置き換える前の項目：同じプロジェクトの、まだ終わっていない項目だけ
  if p_replace_item_id is not null then
    select mi.* into v_old_before
    from public.main_items mi
    where mi.id = p_replace_item_id
    for update;

    if not found then
      raise exception 'target_missing' using errcode = 'P0002';
    end if;
    if v_old_before.project_id <> v_project_id then
      raise exception 'target_not_in_project' using errcode = '23514';
    end if;
    if v_old_before.status <> 'open' then
      raise exception 'target_not_open' using errcode = '55000';
    end if;
  end if;

  -- 履歴はすぐ下で書くので、作ったときの履歴のトリガー（log_main_item_added）には書かせない
  perform set_config('branchchat.merge_insert', 'on', true);
  insert into public.main_items (
    project_id, kind, title, body, status, source_branch_id, source_message_id, replaces_item_id
  ) values (
    v_project_id, coalesce(p_kind, 'decision'), v_title, v_body, 'open', v_branch_id, p_message_id, p_replace_item_id
  )
  returning * into v_new;
  perform set_config('branchchat.merge_insert', '', true);

  begin
    insert into public.main_history (project_id, main_item_id, merge_request_id, op, before, after, manual, changed_by, source_message_id)
    values (v_project_id, v_new.id, null, 'add', null, to_jsonb(v_new), true, v_uid, p_message_id);
  exception when unique_violation then
    -- 同時に押されたとき（先に載ったほうが残る）
    raise exception 'already_decided' using errcode = '23505';
  end;

  if p_replace_item_id is not null then
    update public.main_items mi
    set status = 'superseded'
    where mi.id = v_old_before.id
    returning * into v_old_after;

    insert into public.main_history (project_id, main_item_id, merge_request_id, op, before, after, manual, changed_by, source_message_id)
    values (v_project_id, v_old_after.id, null, 'close', to_jsonb(v_old_before), to_jsonb(v_old_after), true, v_uid, p_message_id);
  end if;

  return jsonb_build_object(
    'id', v_new.id,
    'replaced_item_id', p_replace_item_id
  );
end;
$$;

revoke execute on function public.decide_from_message(uuid, text, public.main_item_kind, text, uuid) from public, anon;
grant execute on function public.decide_from_message(uuid, text, public.main_item_kind, text, uuid) to authenticated;

-- ---------------------------------------------------------------
-- 2a. 反映のお願いの「変える」の項目は、変える中身が要る
--     外部キーの連鎖（人が消えて担当が空になる など）は通す（0015 の結論のトリガーと同じ考え方）
--     名前は target_required（merge_request_items_editable）より後に動くように付けている
-- ---------------------------------------------------------------
create or replace function public.check_merge_item_update_content()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if pg_trigger_depth() > 1 then
    return new;
  end if;

  if new.op = 'update'
     and new.kind is null
     and nullif(btrim(coalesce(new.title, '')), '') is null
     and nullif(btrim(coalesce(new.body, '')), '') is null
     and new.assignee_id is null
     and new.due_date is null
     and new.ball_holder_id is null
     and new.next_review_date is null then
    raise exception 'update_no_change' using errcode = '22023';
  end if;

  return new;
end;
$$;

revoke execute on function public.check_merge_item_update_content() from public, anon, authenticated;

create trigger merge_request_items_update_content
  before insert or update on public.merge_request_items
  for each row execute function public.check_merge_item_update_content();

-- ---------------------------------------------------------------
-- 2b. マージの RPC：0015 と同じ中身で、「変える」で今の項目から何も変わらないときに止める所だけ違う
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

        -- 中身が何も変わらない「変える」は反映しない（止めて、全体を戻す）
        if v_after.kind is not distinct from v_before.kind
           and v_after.title is not distinct from v_before.title
           and v_after.body is not distinct from v_before.body
           and v_after.assignee_id is not distinct from v_before.assignee_id
           and v_after.due_date is not distinct from v_before.due_date
           and v_after.ball_holder_id is not distinct from v_before.ball_holder_id
           and v_after.next_review_date is not distinct from v_before.next_review_date then
          raise exception 'update_no_change' using errcode = '22023';
        end if;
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
