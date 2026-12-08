-- branchchat：AI セッション（Claude Code など）から書き込む口（担当M）
-- docs/decisions.md「AI セッションから書き込む口」：書けるのは「ブランチを作る・メッセージを送る・
-- マージ依頼の下書きを作る（項目を足す）」まで。マージ・main の直接の変更・メンバーの操作はできない。
--
-- しくみ
--   ・プロジェクトごとのトークン（agent_tokens）。発行・取り消しは owner だけ（下の RPC）。
--     トークンの値はデータベースで作り、sha256 のハッシュだけを保存する。値は発行の RPC が 1 回だけ返す
--   ・メンバーは一覧（名前・先頭の数文字・作った人・最後に使った時刻・取り消した時刻）を見られる。
--     ハッシュの列は列の権限で見せない（select の権限を列ごとに渡し、token_hash を外す）
--   ・トークンで書く操作は security definer の RPC（agent_*）。anon でも呼べる（Route Handler は
--     service role キーを使わず、公開してよいキーで呼ぶ）。トークンのハッシュから project を決め、
--     そのプロジェクトの中でしか読み書きしない。取り消し済み・発行した人がメンバーでなくなったトークンは弾く
--   ・回数の上限：1 トークン 1 日（日本時間の 0 時で戻る）。Route Handler が環境変数の値を p_limit で渡す。
--     anon から直接 RPC を呼んで大きな p_limit を渡されても超えないよう、データベースの側でも 1000 回で頭打ちにする。
--     成功した呼び出しだけを数える（失敗した呼び出しは何も書かずに巻き戻るため、記録も一緒に消える）
--
-- 書いたものの「だれが」
--   ・作成者（messages.user_id・branches.created_by・merge_requests.created_by）は「トークンを発行した人」にする。
--     既存の画面・RLS・RPC は作成者が人である前提で書かれていて、そのまま動く。だれの責任で書かれたかも分かる
--   ・あわせて agent_token_id を付け、画面で「AI セッション（名前）から」と出せるようにする
--     （messages・branches・merge_requests・merge_request_items）。この列は画面からは書けない（列の権限）
--
-- エラー（短いコード）
--   発行・取り消し：not_authenticated / not_found（メンバーでない）/ not_owner / invalid_name / too_many_tokens
--   トークンで書く：invalid_token / token_revoked / token_inactive / rate_limited / invalid_limit
--                   not_found（このプロジェクトのブランチでない）/ parent_not_in_project / branch_closed
--                   invalid_title / invalid_body / invalid_items / no_items / too_many_items / invalid_item
--                   target_not_in_project / source_not_in_branch / merge_request_open
--   （invalid_item・target_not_in_project・source_not_in_branch は、detail に何番目の項目か（1 から）を入れる）

-- ---------------------------------------------------------------
-- agent_tokens
-- ---------------------------------------------------------------
create table public.agent_tokens (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 50),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  -- 一覧でどのトークンか見分けるための先頭の数文字（例 bca_1a2b3c）。これだけでは使えない
  token_hint text not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references public.profiles (id) on delete set null
);
create index agent_tokens_project_id_idx on public.agent_tokens (project_id, created_at desc);

alter table public.agent_tokens enable row level security;

-- 直接は書かせない（発行・取り消しは RPC）。読むのはハッシュ以外の列だけ
revoke all on public.agent_tokens from anon, authenticated;
grant select (
  id, project_id, name, token_hint, created_by, created_at, last_used_at, revoked_at, revoked_by
) on public.agent_tokens to authenticated;

create policy agent_tokens_select on public.agent_tokens
  for select to authenticated
  using (public.is_project_member(project_id));

-- ---------------------------------------------------------------
-- agent_token_usage（回数の記録。だれにも直接は見せない・書かせない）
-- ---------------------------------------------------------------
create table public.agent_token_usage (
  id uuid primary key default gen_random_uuid(),
  token_id uuid not null references public.agent_tokens (id) on delete cascade,
  kind text not null check (kind in ('context', 'create_branch', 'post_message', 'add_draft_items')),
  created_at timestamptz not null default now()
);
create index agent_token_usage_token_id_created_at_idx on public.agent_token_usage (token_id, created_at);

alter table public.agent_token_usage enable row level security;
revoke all on public.agent_token_usage from anon, authenticated;

-- ---------------------------------------------------------------
-- 「AI セッションから」の印
-- 画面からの insert は列の権限で絞ってあるので（messages・branches・merge_requests は 0006・0013）、
-- 新しい列は画面からは入れられない。merge_request_items は insert の列を絞っていなかったので、ここで絞る
-- ---------------------------------------------------------------
alter table public.messages
  add column agent_token_id uuid references public.agent_tokens (id) on delete set null;
alter table public.branches
  add column agent_token_id uuid references public.agent_tokens (id) on delete set null;
alter table public.merge_requests
  add column agent_token_id uuid references public.agent_tokens (id) on delete set null;
alter table public.merge_request_items
  add column agent_token_id uuid references public.agent_tokens (id) on delete set null;

revoke insert on public.merge_request_items from authenticated;
grant insert (
  id, merge_request_id, op, target_main_item_id, kind, title, body, assignee_id, due_date,
  ball_holder_id, next_review_date, source_message_ids
) on public.merge_request_items to authenticated;

-- ---------------------------------------------------------------
-- RPC：発行（owner だけ）。トークンの値を 1 回だけ返す
-- 値は bca_ + 64 文字の 16 進（gen_random_uuid を 2 つ。強い乱数で 244 ビット）
-- ハッシュは sha256(値の UTF-8) の 16 進。Route Handler（lib/agent/token.ts）も同じ計算をする
-- ---------------------------------------------------------------
create or replace function public.issue_agent_token(p_project_id uuid, p_name text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := btrim(coalesce(p_name, ''));
  v_token text;
  v_row public.agent_tokens%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if p_project_id is null or not public.is_project_member(p_project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if not public.is_project_owner(p_project_id) then
    raise exception 'not_owner' using errcode = '42501';
  end if;

  if char_length(v_name) not between 1 and 50 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;

  -- 使えるトークンは 1 プロジェクト 20 個まで（作りっぱなしを防ぐ）
  if (select count(*) from public.agent_tokens t
      where t.project_id = p_project_id and t.revoked_at is null) >= 20 then
    raise exception 'too_many_tokens' using errcode = '54000';
  end if;

  v_token := 'bca_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');

  insert into public.agent_tokens (project_id, name, token_hash, token_hint, created_by)
  values (
    p_project_id, v_name,
    encode(sha256(convert_to(v_token, 'UTF8')), 'hex'),
    left(v_token, 10),
    v_uid
  )
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'name', v_row.name,
    'token', v_token,
    'token_hint', v_row.token_hint,
    'created_at', v_row.created_at
  );
end;
$$;

-- ---------------------------------------------------------------
-- RPC：取り消し（owner だけ）。取り消し済みならそのときの時刻を返す
-- ---------------------------------------------------------------
create or replace function public.revoke_agent_token(p_token_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.agent_tokens%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select t.* into v_row from public.agent_tokens t where t.id = p_token_id for update;

  if not found or not public.is_project_member(v_row.project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if not public.is_project_owner(v_row.project_id) then
    raise exception 'not_owner' using errcode = '42501';
  end if;

  if v_row.revoked_at is null then
    update public.agent_tokens
    set revoked_at = now(), revoked_by = v_uid
    where id = p_token_id
    returning * into v_row;
  end if;

  return jsonb_build_object('id', v_row.id, 'revoked_at', v_row.revoked_at);
end;
$$;

revoke execute on function public.issue_agent_token(uuid, text) from public, anon;
revoke execute on function public.revoke_agent_token(uuid) from public, anon;
grant execute on function public.issue_agent_token(uuid, text) to authenticated;
grant execute on function public.revoke_agent_token(uuid) to authenticated;

-- ---------------------------------------------------------------
-- 内部用：トークンを確かめ、回数を数えて 1 回分を記録する（agent_* の RPC の最初に呼ぶ）
-- トークンの行を for update で押さえるので、同じトークンの呼び出しは 1 つずつ数えられる
-- だれからも直接は呼べない（security definer の agent_* の中からだけ）。
-- PostgREST が公開するのは public だけなので、private スキーマに置いて /rpc にも型の生成にも出さない
-- ---------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.agent_use_token(p_token_hash text, p_kind text, p_limit int)
returns public.agent_tokens
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.agent_tokens%rowtype;
  v_limit int;
  v_since timestamptz;
  v_used int;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_token' using errcode = '28000';
  end if;

  select t.* into v_row from public.agent_tokens t where t.token_hash = p_token_hash for update;

  if not found then
    raise exception 'invalid_token' using errcode = '28000';
  end if;

  if v_row.revoked_at is not null then
    raise exception 'token_revoked' using errcode = '28000';
  end if;

  -- 発行した人がもうメンバーでない（抜けた・外された・退会した）なら使えない
  if v_row.created_by is null or not exists (
    select 1 from public.project_members m
    where m.project_id = v_row.project_id and m.user_id = v_row.created_by
  ) then
    raise exception 'token_inactive' using errcode = '42501';
  end if;

  if p_limit is null or p_limit < 1 then
    raise exception 'invalid_limit' using errcode = '22023';
  end if;
  v_limit := least(p_limit, 1000);

  -- 日本時間の今日の 0 時（reserve_ai_usage と同じ求め方）
  v_since := (date_trunc('day', (now() at time zone 'UTC') + interval '9 hours') - interval '9 hours') at time zone 'UTC';

  select count(*)::int into v_used
  from public.agent_token_usage u
  where u.token_id = v_row.id and u.created_at >= v_since;

  if v_used >= v_limit then
    raise exception 'rate_limited' using errcode = '54000', detail = v_limit::text;
  end if;

  insert into public.agent_token_usage (token_id, kind) values (v_row.id, p_kind);
  update public.agent_tokens set last_used_at = now() where id = v_row.id;

  return v_row;
end;
$$;

revoke execute on function private.agent_use_token(text, text, int) from public, anon, authenticated;

-- ---------------------------------------------------------------
-- RPC：書くために要る範囲を読む（プロジェクト名・未完了の main 項目・ブランチの一覧）
-- ---------------------------------------------------------------
create or replace function public.agent_get_context(p_token_hash text, p_limit int)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_token public.agent_tokens%rowtype;
begin
  v_token := private.agent_use_token(p_token_hash, 'context', p_limit);

  return jsonb_build_object(
    'project', (select jsonb_build_object('id', p.id, 'name', p.name)
                from public.projects p where p.id = v_token.project_id),
    'token', jsonb_build_object('id', v_token.id, 'name', v_token.name),
    'main_items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', x.id, 'kind', x.kind, 'title', x.title, 'body', x.body, 'status', x.status,
               'due_date', x.due_date, 'next_review_date', x.next_review_date) order by x.created_at, x.id)
      from (
        select mi.* from public.main_items mi
        where mi.project_id = v_token.project_id and mi.status = 'open'
        order by mi.created_at, mi.id
        limit 200
      ) x
    ), '[]'::jsonb),
    'branches', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', x.id, 'title', x.title, 'state', x.state, 'origin', x.origin,
               'parent_main_item_id', x.parent_main_item_id, 'last_message_at', x.last_message_at,
               'created_at', x.created_at) order by coalesce(x.last_message_at, x.created_at) desc, x.id)
      from (
        select b.* from public.branches b
        where b.project_id = v_token.project_id
        order by coalesce(b.last_message_at, b.created_at) desc, b.id
        limit 100
      ) x
    ), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------
-- RPC：ブランチを作る（最初のメッセージも付けられる）
-- ---------------------------------------------------------------
create or replace function public.agent_create_branch(
  p_token_hash text,
  p_limit int,
  p_title text,
  p_parent_main_item_id uuid default null,
  p_body text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_token public.agent_tokens%rowtype;
  v_title text := btrim(coalesce(p_title, ''));
  v_branch_id uuid;
  v_message_id uuid;
begin
  v_token := private.agent_use_token(p_token_hash, 'create_branch', p_limit);

  if char_length(v_title) not between 1 and 200 then
    raise exception 'invalid_title' using errcode = '22023';
  end if;

  if p_body is not null and char_length(btrim(p_body)) not between 1 and 10000 then
    raise exception 'invalid_body' using errcode = '22023';
  end if;

  if p_parent_main_item_id is not null and not exists (
    select 1 from public.main_items mi
    where mi.id = p_parent_main_item_id and mi.project_id = v_token.project_id
  ) then
    raise exception 'parent_not_in_project' using errcode = '23514';
  end if;

  insert into public.branches (project_id, title, parent_main_item_id, origin, created_by, agent_token_id)
  values (v_token.project_id, v_title, p_parent_main_item_id, 'chat', v_token.created_by, v_token.id)
  returning id into v_branch_id;

  if p_body is not null then
    insert into public.messages (branch_id, user_id, body, agent_token_id)
    values (v_branch_id, v_token.created_by, p_body, v_token.id)
    returning id into v_message_id;
  end if;

  return jsonb_build_object('branch_id', v_branch_id, 'message_id', v_message_id);
end;
$$;

-- ---------------------------------------------------------------
-- RPC：メッセージを送る（マージ済み・クローズのブランチには送らない）
-- ---------------------------------------------------------------
create or replace function public.agent_post_message(
  p_token_hash text,
  p_limit int,
  p_branch_id uuid,
  p_body text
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
  v_message public.messages%rowtype;
begin
  v_token := private.agent_use_token(p_token_hash, 'post_message', p_limit);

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

  if p_body is null or char_length(btrim(p_body)) not between 1 and 10000 then
    raise exception 'invalid_body' using errcode = '22023';
  end if;

  insert into public.messages (branch_id, user_id, body, agent_token_id)
  values (p_branch_id, v_token.created_by, p_body, v_token.id)
  returning * into v_message;

  return jsonb_build_object('message_id', v_message.id, 'created_at', v_message.created_at);
end;
$$;

-- ---------------------------------------------------------------
-- RPC：マージ依頼の下書きに項目を足す（下書きが無ければ作る）
-- 提出（open）・マージはできない。それは人が画面から行う。
-- 項目の形は lib/ai/contracts.ts の DraftItem と同じ（op, kind, title, body, target_main_item_id, source_message_ids）。
-- add_candidates_to_draft（0014）と違い、形・所属が合わない項目があれば黙って外さず、全体をエラーにする
-- （呼ぶ側が AI なので、何が悪かったかを返して直してもらう）。重なり（op・対象・正規化したタイトル）は外して数を返す。
-- ---------------------------------------------------------------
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
    v_target_text := v_elem ->> 'target_main_item_id';

    if v_op is null or v_op not in ('add', 'update', 'close')
       or (v_kind is not null and v_kind not in ('decision', 'task', 'pending'))
       or char_length(coalesce(v_title, '')) > 200
       or char_length(coalesce(v_body, '')) > 10000 then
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

    v_rows := v_rows || jsonb_build_array(jsonb_build_object(
      'op', v_op, 'kind', v_kind, 'title', v_title,
      'body', case when v_op = 'add' then coalesce(v_body, '') else v_body end,
      'target_main_item_id', v_target, 'source_message_ids', to_jsonb(v_sources)));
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
      merge_request_id, op, target_main_item_id, kind, title, body, source_message_ids, agent_token_id
    ) values (
      v_request.id,
      (v_row ->> 'op')::public.merge_op,
      (v_row ->> 'target_main_item_id')::uuid,
      (v_row ->> 'kind')::public.main_item_kind,
      v_row ->> 'title',
      v_row ->> 'body',
      array(select jsonb_array_elements_text(v_row -> 'source_message_ids')::uuid),
      v_token.id
    );
    v_added := v_added + 1;
  end loop;

  return jsonb_build_object(
    'merge_request_id', v_request.id, 'status', 'draft',
    'added', v_added, 'duplicates', v_duplicates);
end;
$$;

-- トークンで書く RPC は anon（Route Handler の公開してよいキー）と authenticated から呼べる。
-- 守りはトークンのハッシュ（推測できない 244 ビットの値のハッシュ）と、関数の中の確かめ
revoke execute on function public.agent_get_context(text, int) from public;
revoke execute on function public.agent_create_branch(text, int, text, uuid, text) from public;
revoke execute on function public.agent_post_message(text, int, uuid, text) from public;
revoke execute on function public.agent_add_draft_items(text, int, uuid, jsonb) from public;
grant execute on function public.agent_get_context(text, int) to anon, authenticated;
grant execute on function public.agent_create_branch(text, int, text, uuid, text) to anon, authenticated;
grant execute on function public.agent_post_message(text, int, uuid, text) to anon, authenticated;
grant execute on function public.agent_add_draft_items(text, int, uuid, jsonb) to anon, authenticated;
