import { handleMergeDraft } from "@/lib/ai/handlers";
import { createClient } from "@/lib/supabase/server";

// POST /api/ai/merge-draft { branchId } → { items, provider, model }（形は lib/ai/contracts.ts）
// ログイン中の人の権限（RLS が効く）でブランチ・メッセージ・main 項目を読み、AI で下書きを作る。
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
  return handleMergeDraft(request, { supabase });
}
