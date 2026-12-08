// touch_project_visit を「1 回開いたら 1 回だけ」呼ぶための入れ物。
//
// touch_project_visit は前回の時刻を返して、今の時刻に書き換える。
// React の StrictMode（開発時）では effect が「実行 → 片付け → 実行」と 2 回走るので、
// そのまま 2 回呼ぶと、2 回目は 1 回目で書いた「今」を前回として受け取ってしまい、
// いつも「前回から変わったことはありません」になる。
// そこで同じプロジェクトへの呼び出しは、進行中か、終わってから少しの間は同じ結果を使い回す。
// 第8周 H6：使い回すのは同じ人の呼び出しだけ（cacheKey に人を入れる）。デモの視点を切り替えた直後に、
// 前の人（PM）の結果を次の人（営業）の「前回」として使わないように。

import type { TypedSupabaseClient } from "@/lib/supabase/client";

/** 終わってから結果を使い回す時間。StrictMode の 2 回目と、すぐの再描画をまとめる */
const REUSE_MS = 2000;

const calls = new Map<string, Promise<string | null>>();

/** 前回の時刻（初めてなら null）を返す。失敗したら Supabase のエラーで reject */
export function touchProjectVisitOnce(
  supabase: TypedSupabaseClient,
  projectId: string,
  cacheKey: string = projectId,
): Promise<string | null> {
  const existing = calls.get(cacheKey);
  if (existing) return existing;

  const call = (async () => {
    const { data, error } = await supabase.rpc("touch_project_visit", { p_project_id: projectId });
    if (error) throw error;
    return data ?? null;
  })();
  calls.set(cacheKey, call);

  const forget = () => {
    setTimeout(() => {
      if (calls.get(cacheKey) === call) calls.delete(cacheKey);
    }, REUSE_MS);
  };
  call.then(forget, () => {
    // 失敗はすぐ忘れる（「もう一度読み込む」で呼び直せるように）
    if (calls.get(cacheKey) === call) calls.delete(cacheKey);
  });
  return call;
}
