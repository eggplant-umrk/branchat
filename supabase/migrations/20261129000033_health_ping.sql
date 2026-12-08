-- 公開版の確かめ口（/api/health）が呼ぶ関数（第8周、ユーザーのお願い：クラウドの Supabase が止まらないように）
-- ログインしていない人（anon）には読める表が無いので、表を読まずに DB の時刻だけを返す。
-- 書き込まない・表を読まない・個人の情報を返さない。GitHub Actions が 1 日 1 回、/api/health 経由で呼ぶ。
create or replace function public.health_ping()
returns timestamptz
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.now();
$$;

comment on function public.health_ping() is '確かめ口（/api/health）用。DB の時刻だけを返す。表は読まない。';

revoke execute on function public.health_ping() from public;
grant execute on function public.health_ping() to anon, authenticated;
