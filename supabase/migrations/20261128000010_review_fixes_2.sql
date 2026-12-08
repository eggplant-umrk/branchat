-- branchchat：レビューの指摘への対応（第3周）
-- 既存の migration は書き換えず、ここで関数・列・権限を上書き・追加する。

-- ---------------------------------------------------------------
-- 指摘1：マージ済みのブランチは、手で状態を変えられない
-- 0009 の check_branch_state は、マージ済みのブランチを discussing・stale・closed に戻せた。
-- old.state が merged なら、変更先が何であっても state_not_allowed にする。
-- （マージ依頼の RPC が branchchat.allow_state を立てているあいだは今までどおり通す）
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

  if old.state = 'merged' then
    raise exception 'state_not_allowed' using errcode = '42501';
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

-- ---------------------------------------------------------------
-- 指摘3：AI の回数を「数える・入れる」を 1 つの RPC にする
-- 今までは Route Handler が「数える → 入れる → 数え直す」をしていたため、同時に来たリクエストが
-- 互いの記録を見て両方とも 429 になり、上限の最後の 1 回が無駄になることがあった。
-- この RPC は、ユーザーごとの advisory lock（トランザクションの終わりで外れる）で順番に並べてから数える。
-- 後から来た呼び出しは前の呼び出しのコミットを待ち、その記録を数えに入れる（read committed のため）。
-- 「今日」は日本時間の 0 時から（lib/ai/handlers.ts の startOfJstDay と同じ）。
-- 戻り値：{ allowed: 上限内で記録したか, used: 今日の回数（記録した分を含む）, limit: 上限 }
-- エラー：not_authenticated / not_found（メンバーでない）/ invalid_limit
--
-- 指摘2：AI_FALLBACK で Claude を呼び直すときも、呼ぶ前にもう 1 回分をこの RPC で予約する。
-- どの AI の分かを残すため、ai_usage に provider（null 可）を足し、p_provider で受け取る。
-- ---------------------------------------------------------------
alter table public.ai_usage
  add column provider text check (provider is null or provider in ('gemini', 'claude'));

create or replace function public.reserve_ai_usage(
  p_project_id uuid,
  p_kind text,
  p_limit int,
  p_provider text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_since timestamptz;
  v_used int;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if p_project_id is null or not public.is_project_member(p_project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if p_limit is null or p_limit < 1 then
    raise exception 'invalid_limit' using errcode = '22023';
  end if;

  -- 同じ人の呼び出しを 1 つずつ通す（ほかの人の呼び出しは待たせない）
  perform pg_advisory_xact_lock(hashtext(v_uid::text));

  -- 日本時間の今日の 0 時（タイムゾーンの設定に左右されないよう、UTC から 9 時間ずらして求める）
  v_since := (date_trunc('day', (now() at time zone 'UTC') + interval '9 hours') - interval '9 hours') at time zone 'UTC';

  select count(*)::int into v_used
  from public.ai_usage u
  where u.user_id = v_uid and u.created_at >= v_since;

  if v_used >= p_limit then
    return jsonb_build_object('allowed', false, 'used', v_used, 'limit', p_limit);
  end if;

  insert into public.ai_usage (user_id, project_id, kind, provider)
  values (v_uid, p_project_id, p_kind, p_provider);

  return jsonb_build_object('allowed', true, 'used', v_used + 1, 'limit', p_limit);
end;
$$;

revoke execute on function public.reserve_ai_usage(uuid, text, int, text) from public, anon;
grant execute on function public.reserve_ai_usage(uuid, text, int, text) to authenticated;

-- ---------------------------------------------------------------
-- 指摘7：マージ依頼が open（レビュー待ち）になった時刻を残す
-- 「前回からの変化」のマージ待ちと、自分待ちの一覧の待たせている時間は、この時刻を起点にする
-- （今までは作られた時刻 created_at で、下書きのまま長く置いたものが古く見えていた）。
-- 書けるのは open_merge_request だけ（authenticated には insert・update の列の権限を渡さない）。
-- この migration より前に open になった行は null のまま。画面のコードは null なら created_at を使う。
-- ---------------------------------------------------------------
alter table public.merge_requests add column opened_at timestamptz;

-- 0009 と同じ中身で、open にするときに opened_at = now() を入れる所だけ違う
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

  update public.merge_requests set status = 'open', opened_at = now() where id = p_merge_request_id;
  perform set_config('branchchat.allow_state', 'on', true);
  update public.branches set state = 'merge_pending' where id = v_request.branch_id;
  perform set_config('branchchat.allow_state', '', true);

  return jsonb_build_object('id', p_merge_request_id, 'status', 'open');
end;
$$;