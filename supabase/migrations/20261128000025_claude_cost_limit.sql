-- ---------------------------------------------------------------
-- Claude で答えた分だけの金額の合計（担当 K、2026-11-28）
-- Claude の API の分は、ほかのハッカソンでも使うクレジットから出る。branchat が使い切らないよう、
-- アプリの側で Claude の分だけの上限（CLAUDE_DAILY_COST_LIMIT_USD・CLAUDE_MONTHLY_COST_LIMIT_USD）を足す。
-- Claude を呼ぶ直前に、lib/ai/handlers.ts が「今日の 0 時から」と「今月の 1 日 0 時から」（どちらも日本時間）で
-- この関数を呼び、上限に届いていれば Claude を呼ばない。
--
-- どちらの AI の分か：ai_usage.provider（20261128000010 で追加済み。reserve_ai_usage が呼ぶ AI ごとに 1 行入れる。
-- 予備の Claude を呼ぶときは provider='claude' の行をもう 1 つ入れ、金額はその行に書く）。
-- provider が無い古い行は、model が claude で始まるものを Claude の分と数える。
--
-- 1 人 1 日 1 ドルまでで数える考え方（ai_cost_today）には合わせない：
--   この上限は実際のクレジット（お金）を守るためのもので、多めに数える方が安全。1 人分を頭打ちにすると、
--   本当に使った金額より少なく数えて上限を超えうる。わざと大きな金額を書かれると予備の Claude が全員分止まるが、
--   主の Gemini はそのまま使え、お金は増えない（20261128000018 の「残る弱点」と同じく受け入れる）。
-- ---------------------------------------------------------------

create or replace function public.claude_cost_since(p_since timestamptz)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_total numeric;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if p_since is null then
    raise exception 'invalid_value' using errcode = '22023';
  end if;

  -- 返すのは合計の数字だけ（だれがどのプロジェクトで使ったかは返さない）
  select coalesce(sum(u.cost_usd), 0) into v_total
  from public.ai_usage u
  where u.created_at >= p_since
    and (u.provider = 'claude' or (u.provider is null and u.model like 'claude%'));

  return v_total;
end;
$$;

revoke execute on function public.claude_cost_since(timestamptz) from public, anon;
grant execute on function public.claude_cost_since(timestamptz) to authenticated;
