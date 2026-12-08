-- branchat：変わった記録の 1 件を取り消す（リバート。第7周、担当 HA、2026-11-29）
--
-- プロジェクト全体の変わった記録（/projects/[projectId]/history）から、1 件の変更を取り消して前の状態に戻す。
-- 取り消しも変わった記録の 1 件として残す（誰が・いつ・どの変更を取り消したか）。
--
-- 1. main_history に列を 1 つ足す
--    reverts_history_id  この行が取り消した変更の記録（取り消しの行だけ入る。元の記録が消えたら null）
--    ・同じ変更は 1 回だけ取り消せる（一意の索引。同時に 2 回押されても索引が止める）
-- 2. RPC revert_main_history(p_history_id) returns jsonb
--    ・管理する人（owner）だけ（RLS は今までどおり：main_history は読むだけ、main_items は直接更新できない）
--    ・戻すのは項目の中身（種類・題名・本文・状態・結論・担当・期限・番の人・見直す日）。出どころの列は変えない
--    ・取り消しの記録：op = update、manual = true、changed_by = 押した人、merge_request_id = null、
--      before = 取り消す直前の項目、after = 戻した後の項目、reverts_history_id = 取り消した記録
--    ・取り消せないとき（勝手に上書きしない）
--      - その変更のあとに、同じ項目がさらに変わっている（後の記録がある、または今の中身がその変更の後と違う）
--      - 追加の記録（戻すと項目を消すことになり、記録がたどれなくなるため。要らなければ項目を終える）
--      - 置き換え（発言から決まったことにする）で「置き換え済み」になった記録（新しい項目の側と食い違うため）
--      - 前の担当・番の人が、もうこのプロジェクトのメンバーでない
--
-- エラー（短いコード）
--   not_authenticated（28000）
--   not_found（P0002）            記録が無い・メンバーでない（記録があるかどうかを見せない）
--   not_owner（42501）            管理する人でない
--   item_missing（P0002）         項目が消されている
--   cannot_revert_add（55000）    追加の記録
--   cannot_revert_supersede（55000） 置き換えの記録
--   already_reverted（23505）     もう取り消してある
--   changed_after（55000）        そのあとに項目がさらに変わっている
--   person_not_member（23514）    前の担当・番の人がもうメンバーでない

-- ---------------------------------------------------------------
-- 1. 列と索引
-- ---------------------------------------------------------------
alter table public.main_history
  add column reverts_history_id uuid references public.main_history (id) on delete set null;
create unique index main_history_reverted_once
  on public.main_history (reverts_history_id)
  where reverts_history_id is not null;

-- 項目ごとの記録を新しい順に引く（後の記録があるかを確かめる）
create index if not exists main_history_main_item_id_idx
  on public.main_history (main_item_id, created_at desc);

-- ---------------------------------------------------------------
-- 2. 取り消しの RPC
-- ---------------------------------------------------------------
create or replace function public.revert_main_history(p_history_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_history public.main_history%rowtype;
  v_before public.main_items%rowtype;
  v_after public.main_items%rowtype;
  v_now jsonb;
  v_field text;
  v_assignee uuid;
  v_ball_holder uuid;
  v_new_id uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select h.* into v_history from public.main_history h where h.id = p_history_id;

  if not found or not public.is_project_member(v_history.project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if not public.is_project_owner(v_history.project_id) then
    raise exception 'not_owner' using errcode = '42501';
  end if;

  if v_history.op = 'add' then
    raise exception 'cannot_revert_add' using errcode = '55000';
  end if;

  if v_history.op = 'close' and v_history.after ->> 'status' = 'superseded' then
    raise exception 'cannot_revert_supersede' using errcode = '55000';
  end if;

  if v_history.main_item_id is null or v_history.before is null or v_history.after is null then
    raise exception 'item_missing' using errcode = 'P0002';
  end if;

  -- 同じ項目への変更が同時に走らないよう、項目を先に押さえる
  select mi.* into v_before
  from public.main_items mi
  where mi.id = v_history.main_item_id
  for update;

  if not found or v_before.project_id <> v_history.project_id then
    raise exception 'item_missing' using errcode = 'P0002';
  end if;

  if exists (select 1 from public.main_history h where h.reverts_history_id = v_history.id) then
    raise exception 'already_reverted' using errcode = '23505';
  end if;

  -- そのあとに同じ項目がさらに変わっていたら取り消さない
  if exists (
    select 1 from public.main_history h
    where h.main_item_id = v_history.main_item_id
      and h.id <> v_history.id
      and h.created_at > v_history.created_at
  ) then
    raise exception 'changed_after' using errcode = '55000';
  end if;

  -- 記録の無い変更や、同じ時刻の別の変更も見落とさないよう、今の中身がその変更の後と同じかを比べる
  -- （古い記録には結論の列が無いことがあるので、無い値は null として比べる）
  v_now := to_jsonb(v_before);
  foreach v_field in array array[
    'kind', 'title', 'body', 'status', 'conclusion', 'assignee_id', 'due_date', 'ball_holder_id', 'next_review_date'
  ] loop
    if coalesce(v_now -> v_field, 'null'::jsonb) is distinct from coalesce(v_history.after -> v_field, 'null'::jsonb) then
      raise exception 'changed_after' using errcode = '55000';
    end if;
  end loop;

  -- 前の担当・番の人は、今もこのプロジェクトのメンバーであること
  v_assignee := nullif(v_history.before ->> 'assignee_id', '')::uuid;
  v_ball_holder := nullif(v_history.before ->> 'ball_holder_id', '')::uuid;
  if (v_assignee is not null and not exists (
        select 1 from public.project_members m
        where m.project_id = v_history.project_id and m.user_id = v_assignee))
     or (v_ball_holder is not null and not exists (
        select 1 from public.project_members m
        where m.project_id = v_history.project_id and m.user_id = v_ball_holder)) then
    raise exception 'person_not_member' using errcode = '23514';
  end if;

  update public.main_items mi set
    kind = coalesce((v_history.before ->> 'kind')::public.main_item_kind, mi.kind),
    title = coalesce(v_history.before ->> 'title', mi.title),
    body = coalesce(v_history.before ->> 'body', mi.body),
    status = coalesce((v_history.before ->> 'status')::public.main_item_status, mi.status),
    conclusion = case when v_history.before ? 'conclusion' then v_history.before ->> 'conclusion' else mi.conclusion end,
    assignee_id = v_assignee,
    due_date = (v_history.before ->> 'due_date')::date,
    ball_holder_id = v_ball_holder,
    next_review_date = (v_history.before ->> 'next_review_date')::date
  where mi.id = v_before.id
  returning * into v_after;

  insert into public.main_history (
    project_id, main_item_id, merge_request_id, op, before, after, manual, changed_by, reverts_history_id
  ) values (
    v_after.project_id, v_after.id, null, 'update', to_jsonb(v_before), to_jsonb(v_after), true, v_uid, v_history.id
  )
  returning id into v_new_id;

  return jsonb_build_object('id', v_new_id, 'main_item_id', v_after.id, 'reverts_history_id', v_history.id);
end;
$$;

revoke execute on function public.revert_main_history(uuid) from public, anon;
grant execute on function public.revert_main_history(uuid) to authenticated;
