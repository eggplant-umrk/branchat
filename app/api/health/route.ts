import { createClient } from "@supabase/supabase-js";
import { connection } from "next/server";
import { checkHealth } from "@/lib/health";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, hasSupabaseEnv } from "@/lib/supabase/env";

// 公開版の確かめ口。DB を 1 回だけ軽く読み、「ok」と時刻と版の印だけ返す（中身は lib/health.ts）。
// 版の印（commit の短い番号）は next.config.ts がビルドのときに BUILD_VERSION として埋め込む。
// ログインは要らない。表は読まず、DB の時刻を返す関数（health_ping）を 1 回呼ぶだけなので、個人の情報は読まない。
// GitHub Actions（.github/workflows/keep-db-awake.yml）が 1 日 1 回開く。
export async function GET() {
  // リクエストのたびに DB を読む（ビルド時の結果で固定しない）
  await connection();

  const result = await checkHealth(async () => {
    if (!hasSupabaseEnv()) return "接続先が無い";
    const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    // 表は読まず、DB の時刻を返すだけの関数を 1 回呼ぶ（migration 0033。ログインしていない人には読める表が無いため）
    const { data, error } = await supabase.rpc("health_ping");
    if (!error && !data) return "返事が空";
    return error ? "問い合わせに失敗" : null;
  }, undefined, process.env.BUILD_VERSION);
  return Response.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
}
