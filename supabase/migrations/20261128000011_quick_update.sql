-- branchchat：その場でさばく（担当G）
-- 項目の画面から、マージ依頼を通さずに「状態・ボールを持つ人・次に見直す日」だけを変える。
-- タイトル・本文・種類はここでは変えられない（それはマージ依頼で）。
-- 変えたら main_history に before / after を残す（op は update、merge_request_id は null）。
--
-- main_history に 2 つの列を足す
--   manual      手での変更なら true（マージ依頼からの変更は false）。
--               マージ依頼が消されたとき（ブランチの削除）も merge_request_id は null になるので、
--               merge_request_id だけでは「手での変更」と見分けられないため
--   changed_by  手で変えた人（マージ依頼からの変更では null。マージした人は merge_requests.merged_by）
--
-- RPC
--   quick_update_main_item(p_item_id, p_status, p_ball_holder_id, p_clear_ball_holder,
--                          p_next_review_date, p_clear_next_review_date) returns jsonb
--   null の引数は「変えない」。ボールを持つ人・見直し日を空にするときは p_clear_* を true にする
-- エラー（短いコード）
--   not_authenticated / not_found（メンバーでない人にも、項目があるかどうかを見せない）
--   person_not_member / conflicting_args

alter table public.main_history
  add column manual boolean not null default false,
  add column changed_by uuid references public.profiles (id) on delete set null;

create or replace function public.quick_update_main_item(
  p_item_id uuid,
  p_status public.main_item_status default null,
  p_ball_holder_id uuid default null,
  p_clear_ball_holder boolean default false,
  p_next_review_date date default null,
  p_clear_next_review_date boolean default false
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

  if v_status is distinct from v_before.status then
    v_changed := array_append(v_changed, 'status');
  end if;
  if v_ball_holder_id is distinct from v_before.ball_holder_id then
    v_changed := array_append(v_changed, 'ball_holder_id');
  end if;
  if v_next_review_date is distinct from v_before.next_review_date then
    v_changed := array_append(v_changed, 'next_review_date');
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
    end
  where mi.id = v_before.id
  returning * into v_after;

  insert into public.main_history (project_id, main_item_id, merge_request_id, op, before, after, manual, changed_by)
  values (v_after.project_id, v_after.id, null, 'update', to_jsonb(v_before), to_jsonb(v_after), true, v_uid)
  returning id into v_history_id;

  return jsonb_build_object('id', v_after.id, 'changed', to_jsonb(v_changed), 'history_id', v_history_id);
end;
$$;

revoke execute on function public.quick_update_main_item(uuid, public.main_item_status, uuid, boolean, date, boolean)
  from public, anon;
grant execute on function public.quick_update_main_item(uuid, public.main_item_status, uuid, boolean, date, boolean)
  to authenticated;
