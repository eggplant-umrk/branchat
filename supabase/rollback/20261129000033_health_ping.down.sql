-- migration 20261129000033_health_ping.sql を打ち消す SQL（戻すときだけ、手で流す。ふだんは流さない）
-- 0033 は関数 public.health_ping() を 1 つ足しただけなので、それを外せば 0033 の前と同じになる。表・列・データには触れない。
-- 流し方（クラウド）：Supabase のダッシュボードの SQL Editor に貼って流す。
-- そのあと migration の記録からも外す：npx supabase migration repair --status reverted 20261129000033 --linked
-- 先に、確かめ口（app/api/health）と GitHub Actions（.github/workflows/keep-db-awake.yml）を戻しておくこと（関数が無いと確かめ口が 503 になる）
drop function if exists public.health_ping();
