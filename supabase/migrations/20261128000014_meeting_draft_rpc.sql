-- branchchat：第4周のレビューの指摘への対応（議事録の候補を下書きへ入れる RPC など）
-- 既存の migration は書き換えず、ここで関数を足す・上書きする。

-- ---------------------------------------------------------------
-- 指摘2・3：「下書きを用意して候補を入れる」を 1 つの RPC にする
-- 今までは画面が「進行中を読む → 無ければ下書きを作る → 今ある項目を読む → 重なりを除いて insert」を
-- 別々に送っていたため、同時に押すと同じ候補が二重に入ることがあった。
-- この RPC は 1 トランザクションの中で
--   1. 呼んだ人がブランチのプロジェクトのメンバーかを確かめる（違えば not_found）
--   2. マージ済み・クローズのブランチなら入れない（branch_closed）
--   3. 候補の形と所属を確かめる：対象の項目は同じプロジェクトのものだけ、根拠のメッセージは同じブランチのものだけ
--      （対象が合わない候補は外し、合わない根拠のメッセージは落とす）
--   4. 進行中（draft / open）のマージ依頼の行を for update でロックする。無ければ下書きを作ってからロックする
--      （入れるものが 1 件も無ければ、空の下書きは作らない）
--   5. open（レビュー待ち）なら何も入れずに、その id を返す
--   6. 今ある項目と、op・対象・正規化したタイトル（前後の空白を除き、続く空白を 1 つにする）で重なりを見て insert
-- 戻り値：{ merge_request_id, status（'draft' / 'open'、入れる先が無ければ null）, added, skipped, duplicates }
--   added：入れた件数、skipped：形・所属が合わずに外した件数、duplicates：今ある項目や候補どうしで重なって外した件数
-- 候補の形は lib/ai/contracts.ts の DraftItem（op, kind, title, body, target_main_item_id, source_message_ids）。
-- 変換の決まりは components/merge/draftRows.ts の toInsertRows と同じ（タイトルは前後の空白を除いて 200 文字まで）。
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
      if v_target_text is not null and v_target_text ~ c_uuid then
        select mi.id into v_target
        from public.main_items mi
        where mi.id = v_target_text::uuid and mi.project_id = v_project_id;
      end if;
      if v_target is null then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      v_rows := v_rows || jsonb_build_array(jsonb_build_object(
        'op', v_op,
        'kind', case when v_op = 'update' and v_kind in ('decision', 'task', 'pending') then v_kind end,
        'title', case when v_op = 'update' then v_title end,
        'body', case when v_op = 'update' then nullif(v_body, '') end,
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
      merge_request_id, op, target_main_item_id, kind, title, body, source_message_ids
    ) values (
      v_request.id,
      (v_row ->> 'op')::public.merge_op,
      (v_row ->> 'target_main_item_id')::uuid,
      (v_row ->> 'kind')::public.main_item_kind,
      v_row ->> 'title',
      v_row ->> 'body',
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
-- 指摘7：作ったときの履歴（log_main_item_added）で、auth.uid() が無い（サービスロール・管理者の作業など）ときは
-- manual = false にする。今までは manual = true・changed_by = null になり、
-- 「前回から」の欄に「（退会したユーザー）が」と出ていた。
-- 中身は 0013 と同じで、manual の決め方だけ違う。
-- ---------------------------------------------------------------
create or replace function public.log_main_item_added()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if coalesce(current_setting('branchchat.merge_insert', true), '') = 'on' then
    return null;
  end if;

  insert into public.main_history (project_id, main_item_id, merge_request_id, op, before, after, manual, changed_by)
  values (new.project_id, new.id, null, 'add', null, to_jsonb(new), v_uid is not null, v_uid);
  return null;
end;
$$;

revoke execute on function public.log_main_item_added() from public, anon, authenticated;
