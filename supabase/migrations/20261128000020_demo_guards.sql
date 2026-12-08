-- branchchat：デモを公開する前の守り（リーダー、2026-11-28）
--
-- 1. 新規登録は「匿名（デモの入口）」と「許可した人の一覧に載っているメール」だけを通す
--    Supabase Auth は、全体の新規登録（enable_signup）を止めると匿名ログインも断る。
--    そこで全体の新規登録は許したまま、ユーザーを作る前に呼ばれる仕組み（before user created の hook）で、
--    匿名でもなく一覧にも無い新規登録を断る。本番のユーザー（持ち主）は一覧に入れてから作る
-- 2. AI の金額の合計で、1 人が全体の上限を食い潰せないようにする
--    record_ai_cost は自分の行に 5 ドルまで書けるので、1 人が大きな金額を書くと、その日の AI が全員分止まった。
--    全体の合計に入れるときは、1 人の 1 日分を 1 ドルまでで数える（デモの人は 5 回で約 0.1 ドル、ログインした人は 30 回で約 0.6 ドルの見込み）

-- ---------------------------------------------------------------
-- 1. 新規登録の許可の一覧と hook
-- ---------------------------------------------------------------
create table public.signup_allowlist (
  email text primary key check (email = lower(btrim(email)) and char_length(email) between 3 and 320),
  note text not null default '',
  created_at timestamptz not null default now()
);

alter table public.signup_allowlist enable row level security;
-- 画面からは読めない・書けない（持ち主が SQL エディタで入れる）。ポリシーは作らない
revoke all on public.signup_allowlist from anon, authenticated;

-- Supabase Auth から呼ばれる。event の形は { "metadata": {...}, "user": { "email", "is_anonymous", ... } }
-- 通すときは {}、断るときは { "error": { "http_code": 403, "message": "..." } } を返す
create or replace function public.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user jsonb := coalesce(event -> 'user', '{}'::jsonb);
  v_email text := lower(btrim(coalesce(v_user ->> 'email', '')));
begin
  -- 匿名（デモの入口）は通す
  if coalesce((v_user ->> 'is_anonymous')::boolean, false) then
    return '{}'::jsonb;
  end if;

  -- 許可した人の一覧に載っているメールは通す
  if v_email <> '' and exists (select 1 from public.signup_allowlist a where a.email = v_email) then
    return '{}'::jsonb;
  end if;

  return jsonb_build_object(
    'error', jsonb_build_object(
      'http_code', 403,
      'message', '新しいアカウントは作れません。「デモで入る」から試してください。'
    )
  );
end;
$$;

revoke execute on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
grant select on public.signup_allowlist to supabase_auth_admin;

-- ---------------------------------------------------------------
-- 2. 全体の合計は、1 人の 1 日分を 1 ドルまでで数える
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
  c_per_user_cap constant numeric := 1.00;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  -- reserve_ai_usage と同じ求め方（日本時間の 0 時から）
  v_since := (date_trunc('day', (now() at time zone 'UTC') + interval '9 hours') - interval '9 hours') at time zone 'UTC';

  select coalesce(sum(least(per_user.total, c_per_user_cap)), 0) into v_total
  from (
    select u.user_id, coalesce(sum(u.cost_usd), 0) as total
    from public.ai_usage u
    where u.created_at >= v_since
    group by u.user_id
  ) per_user;

  return v_total;
end;
$$;

revoke execute on function public.ai_cost_today() from public, anon;
grant execute on function public.ai_cost_today() to authenticated;
