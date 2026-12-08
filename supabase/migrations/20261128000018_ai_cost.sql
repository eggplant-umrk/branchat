-- ---------------------------------------------------------------
-- AI の金額の記録と、1 日（日本時間）の全員の合計（担当 N）
-- Claude を主の provider にしたので、アプリ側でも 1 日の金額の上限（AI_DAILY_COST_LIMIT_USD、既定 10 ドル）で止める。
--   1. AI を呼ぶ前：ai_cost_today() で今日の全員の合計を見て、上限以上なら AI を呼ばない（lib/ai/handlers.ts）
--   2. 呼ぶ直前：reserve_ai_usage で 1 行入れる（回数の上限。戻り値に行の id を足した）
--   3. 呼んだあと：record_ai_cost でその行にモデル・トークン数・金額を書く（失敗した呼び出しも usage が分かれば書く）
-- 金額はアプリ（lib/ai/pricing.ts）で計算して渡す。DB は形と範囲を確かめるだけ。
--
-- 残る弱点（受け入れる）：record_ai_cost は authenticated から直接呼べるので、メンバーは自分の「まだ金額の無い行」に
-- 上限（1 行 5 ドル）までの大きな金額を書ける。お金は使われないが、その日の AI が全員止まりうる。
-- 1 人の行の数は reserve_ai_usage の回数の上限で頭打ちになる。
-- ---------------------------------------------------------------

alter table public.ai_usage
  add column model text check (model is null or char_length(model) between 1 and 100),
  add column input_tokens int check (input_tokens is null or input_tokens between 0 and 2000000),
  add column output_tokens int check (output_tokens is null or output_tokens between 0 and 2000000),
  add column cost_usd numeric(12, 6) check (cost_usd is null or (cost_usd >= 0 and cost_usd <= 5));

-- 今日の合計を数えるため（全員分を created_at で絞る）
create index ai_usage_created_at_idx on public.ai_usage (created_at);

-- 新しい列は直接は書けない（insert の列の権限は user_id・project_id・kind のまま。update の権限は無い）

-- ---------------------------------------------------------------
-- reserve_ai_usage：引数はそのまま。戻り値に、入れた行の id を足す（記録しなかったときは id なし）
-- 中身は 20261128000010_review_fixes_2.sql と同じ
-- ---------------------------------------------------------------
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
  v_id uuid;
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
  values (v_uid, p_project_id, p_kind, p_provider)
  returning id into v_id;

  return jsonb_build_object('allowed', true, 'used', v_used + 1, 'limit', p_limit, 'id', v_id);
end;
$$;

revoke execute on function public.reserve_ai_usage(uuid, text, int, text) from public, anon;
grant execute on function public.reserve_ai_usage(uuid, text, int, text) to authenticated;

-- ---------------------------------------------------------------
-- record_ai_cost：呼んだあとに、その呼び出しの行にモデル・トークン数・金額を書く
-- 自分の行だけ。1 行に 1 回だけ（書いたあとは変えられない：金額を減らして上限を逃げられないように）
-- 戻り値：{ recorded: true, cost_usd }
-- エラー：not_authenticated / not_found（無い・他人の行）/ already_recorded / invalid_value
-- ---------------------------------------------------------------
create or replace function public.record_ai_cost(
  p_usage_id uuid,
  p_model text,
  p_input_tokens int,
  p_output_tokens int,
  p_cost_usd numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.ai_usage%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if p_model is null or char_length(btrim(p_model)) not between 1 and 100
     or p_input_tokens is null or p_input_tokens not between 0 and 2000000
     or p_output_tokens is null or p_output_tokens not between 0 and 2000000
     or p_cost_usd is null or p_cost_usd < 0 or p_cost_usd > 5 then
    raise exception 'invalid_value' using errcode = '22023';
  end if;

  select * into v_row from public.ai_usage u
  where u.id = p_usage_id and u.user_id = v_uid
  for update;

  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if v_row.cost_usd is not null then
    raise exception 'already_recorded' using errcode = '23505';
  end if;

  update public.ai_usage
  set model = btrim(p_model),
      input_tokens = p_input_tokens,
      output_tokens = p_output_tokens,
      cost_usd = round(p_cost_usd, 6)
  where id = p_usage_id;

  return jsonb_build_object('recorded', true, 'cost_usd', round(p_cost_usd, 6));
end;
$$;

revoke execute on function public.record_ai_cost(uuid, text, int, int, numeric) from public, anon;
grant execute on function public.record_ai_cost(uuid, text, int, int, numeric) to authenticated;

-- ---------------------------------------------------------------
-- ai_cost_today：今日（日本時間の 0 時から）の全員の AI の金額の合計（米ドル）。
-- メンバーかどうかは問わない。返すのは合計の数字だけ（だれがどのプロジェクトで使ったかは返さない）
-- ---------------------------------------------------------------
create or replace function public.ai_cost_today()
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_since timestamptz;
  v_total numeric;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  -- reserve_ai_usage と同じ求め方
  v_since := (date_trunc('day', (now() at time zone 'UTC') + interval '9 hours') - interval '9 hours') at time zone 'UTC';

  select coalesce(sum(u.cost_usd), 0) into v_total
  from public.ai_usage u
  where u.created_at >= v_since;

  return v_total;
end;
$$;

revoke execute on function public.ai_cost_today() from public, anon;
grant execute on function public.ai_cost_today() to authenticated;
