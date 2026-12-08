import { handleMeetingCandidates } from "@/lib/ai/handlers";
import { createClient } from "@/lib/supabase/server";

// POST /api/ai/meeting-candidates { branchId } → { topics, candidates, provider, model }（形は lib/ai/contracts.ts）
// ログイン中の人の権限（RLS が効く）で議事録（ブランチの最初の方のメッセージ）を読み、AI で論点と候補を出す。
export async function POST(request: Request) {
  let supabase;
  try {
    supabase = await createClient();
  } catch {
    return Response.json(
      { error: "サーバーの設定が足りません。" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
  return handleMeetingCandidates(request, { supabase });
}
