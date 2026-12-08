import { connection } from "next/server";
import { handleAgentAddDraftItems } from "@/lib/agent/handlers";
import { createAgentSupabase } from "@/lib/agent/supabase";

// POST /api/agent/merge-drafts { branchId, items } → { merge_request_id, status: "draft", added, duplicates }
// 下書きに項目を足すだけ。提出（レビュー待ちにする）・マージは人が画面から行う。
// Authorization: Bearer <トークン>（プロジェクトの画面で発行）。service role キーは使わない（lib/agent/supabase.ts）。
export async function POST(request: Request) {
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
  return handleAgentAddDraftItems(request, { supabase });
}
