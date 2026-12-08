-- branchchat：担当 L（0015 結論）と担当 M（0016 AI セッションから書き込む口）を合わせたときの食い違いを直す
--
-- 1. 0016 が merge_request_items の insert を列ごとの権限に絞り直したとき、0015 で足した conclusion（結論）の列が
--    入っていなかった。画面から結論つきの close の項目を足せず、マージ依頼が「項目がありません」になっていた
-- 2. AI セッションの口（agent_add_draft_items）でも、close の項目に結論を渡せるようにする
--    （決定・保留の close は結論が必須なので、渡せないと口から閉じられない）

grant insert (conclusion) on public.merge_request_items to authenticated;
create or replace function public.agent_add_draft_items(
  p_token_hash text,
  p_limit int,
  p_branch_id uuid,
  p_items jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_token public.agent_tokens%rowtype;
  v_state public.branch_state;
  v_request public.merge_requests%rowtype;
  v_elem jsonb;
  v_index int := 0;
  v_op text;
  v_kind text;
  v_title text;
  v_body text;
  v_conclusion text;
  v_target_text text;
  v_target uuid;
  v_source_text text;
  v_sources uuid[];
  v_rows jsonb := '[]'::jsonb;
  v_row jsonb;
  v_key text;
  v_seen text[];
  v_added int := 0;
  v_duplicates int := 0;
  c_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
begin
  v_token := private.agent_use_token(p_token_hash, 'add_draft_items', p_limit);

  -- ブランチをクローズする更新と順番に並ぶよう、ブランチの行を for share で読む
  select b.state into v_state
  from public.branches b
  where b.id = p_branch_id and b.project_id = v_token.project_id
  for share;

  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if v_state in ('merged', 'closed') then
    raise exception 'branch_closed' using errcode = '55000';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'invalid_items' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) = 0 then
    raise exception 'no_items' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 50 then
    raise exception 'too_many_items' using errcode = '22023';
  end if;

  -- 1 回目：形と所属を確かめて、入れる行（jsonb）にする。合わなければ何番目かを付けてエラー
  for v_elem in select e.value from jsonb_array_elements(p_items) e
  loop
    v_index := v_index + 1;

    if jsonb_typeof(v_elem) <> 'object' then
      raise exception 'invalid_item' using errcode = '22023', detail = v_index::text;
    end if;

    v_op := v_elem ->> 'op';
    v_kind := v_elem ->> 'kind';
    v_title := nullif(btrim(coalesce(v_elem ->> 'title', '')), '');
    v_body := nullif(btrim(coalesce(v_elem ->> 'body', '')), '');
    v_conclusion := nullif(btrim(coalesce(v_elem ->> 'conclusion', '')), '');
    v_target_text := v_elem ->> 'target_main_item_id';

    if v_op is null or v_op not in ('add', 'update', 'close')
       or (v_kind is not null and v_kind not in ('decision', 'task', 'pending'))
       or char_length(coalesce(v_title, '')) > 200
       or char_length(coalesce(v_body, '')) > 10000
       or char_length(coalesce(v_conclusion, '')) > 2000 then
      raise exception 'invalid_item' using errcode = '22023', detail = v_index::text;
    end if;

    -- 根拠のメッセージは、このブランチのものだけ（順番はそのまま）
    v_sources := '{}';
    if v_elem ? 'source_message_ids' and jsonb_typeof(v_elem -> 'source_message_ids') <> 'null' then
      if jsonb_typeof(v_elem -> 'source_message_ids') <> 'array'
         or jsonb_array_length(v_elem -> 'source_message_ids') > 20 then
        raise exception 'invalid_item' using errcode = '22023', detail = v_index::text;
      end if;
      for v_source_text in select x.value from jsonb_array_elements_text(v_elem -> 'source_message_ids') x
      loop
        if v_source_text !~ c_uuid or not exists (
          select 1 from public.messages m where m.id = v_source_text::uuid and m.branch_id = p_branch_id
        ) then
          raise exception 'source_not_in_branch' using errcode = '23514', detail = v_index::text;
        end if;
        v_sources := v_sources || v_source_text::uuid;
      end loop;
    end if;

    if v_op = 'add' then
      if v_kind is null or v_title is null or v_target_text is not null then
        raise exception 'invalid_item' using errcode = '22023', detail = v_index::text;
      end if;
      v_target := null;
    else
      v_target := null;
      if v_target_text is not null and v_target_text ~ c_uuid then
        select mi.id into v_target
        from public.main_items mi
        where mi.id = v_target_text::uuid and mi.project_id = v_token.project_id;
      end if;
      if v_target is null then
        raise exception 'target_not_in_project' using errcode = '23514', detail = v_index::text;
      end if;
      -- update は変える中身が要る。close は中身を持たない
      if v_op = 'update' and v_kind is null and v_title is null and v_body is null then
        raise exception 'invalid_item' using errcode = '22023', detail = v_index::text;
      end if;
      if v_op = 'close' then
        v_kind := null;
        v_title := null;
        v_body := null;
      end if;
    end if;

    -- 結論は close のときだけ持つ（決定・保留の close で結論が無ければ、0015 のトリガーが conclusion_required で弾く）
    if v_op <> 'close' then
      v_conclusion := null;
    end if;

    v_rows := v_rows || jsonb_build_array(jsonb_build_object(
      'op', v_op, 'kind', v_kind, 'title', v_title,
      'body', case when v_op = 'add' then coalesce(v_body, '') else v_body end,
      'target_main_item_id', v_target, 'source_message_ids', to_jsonb(v_sources),
      'conclusion', v_conclusion));
  end loop;

  -- 入れる先：進行中のマージ依頼の行をロックする。無ければ下書きを作る
  select r.* into v_request
  from public.merge_requests r
  where r.branch_id = p_branch_id and r.status in ('draft', 'open')
  for update;

  if not found then
    insert into public.merge_requests (branch_id, created_by, agent_token_id)
    values (p_branch_id, v_token.created_by, v_token.id)
    on conflict (branch_id) where status in ('draft', 'open') do nothing;

    select r.* into v_request
    from public.merge_requests r
    where r.branch_id = p_branch_id and r.status in ('draft', 'open')
    for update;

    if not found then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
  end if;

  -- レビュー待ちなら足さない（下書きに戻すのは人の判断）
  if v_request.status = 'open' then
    raise exception 'merge_request_open' using errcode = '55000';
  end if;

  -- 2 回目：今ある項目・項目どうしで重なるものを外して入れる
  select coalesce(array_agg(jsonb_build_array(
           i.op::text, i.target_main_item_id,
           regexp_replace(btrim(coalesce(i.title, '')), '\s+', ' ', 'g'))::text), '{}')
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
      merge_request_id, op, target_main_item_id, kind, title, body, source_message_ids, agent_token_id, conclusion
    ) values (
      v_request.id,
      (v_row ->> 'op')::public.merge_op,
      (v_row ->> 'target_main_item_id')::uuid,
      (v_row ->> 'kind')::public.main_item_kind,
      v_row ->> 'title',
      v_row ->> 'body',
      array(select jsonb_array_elements_text(v_row -> 'source_message_ids')::uuid),
      v_token.id,
      v_row ->> 'conclusion'
    );
    v_added := v_added + 1;
  end loop;

  return jsonb_build_object(
    'merge_request_id', v_request.id, 'status', 'draft',
    'added', v_added, 'duplicates', v_duplicates);
end;
$$;
