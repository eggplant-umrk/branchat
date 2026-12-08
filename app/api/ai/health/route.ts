import { connection } from "next/server";
import { handleAiHealth } from "@/lib/ai/handlers";
import { createClient } from "@/lib/supabase/server";

// AI の設定の確認用。ログインしている人にだけ、provider 名と、キーが設定されているか（true/false）、
// 今日（日本時間）の全員の AI の金額の合計と上限（米ドル、数字だけ）を返す。
// キーの値そのものは絶対に返さない。ログインしていなければ 401。
export async function GET() {
  // 環境変数はリクエストのたびに読む（ビルド時の値で固定しない）
  await connection();

  let supabase;
  try {
    supabase = await createClient();
  } catch {
    return Response.json(
      { error: "サーバーの設定が足りません。" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
  return handleAiHealth({ supabase });
}
