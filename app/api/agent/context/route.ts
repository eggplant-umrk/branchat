import { connection } from "next/server";
import { handleAgentContext } from "@/lib/agent/handlers";
import { createAgentSupabase } from "@/lib/agent/supabase";

// GET /api/agent/context → { project, token, main_items（未完了）, branches }。書くために要る範囲だけを読む
// Authorization: Bearer <トークン>（プロジェクトの画面で発行）。service role キーは使わない（lib/agent/supabase.ts）。
export async function GET(request: Request) {
  // 環境変数（AGENT_DAILY_LIMIT）はリクエストのたびに読む（ビルド時の値で固定しない）
  await connection();

  let supabase;
  try {
    supabase = createAgentSupabase();
  } catch {
    return Response.json(
      { error: "サーバーの設定が足りません。" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
  return handleAgentContext(request, { supabase });
}
