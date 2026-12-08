// 使い方の案内の 3 歩目（AI に下書きを作らせる）で、AI が使えなかったときに入れる見本の下書き（12/3）。
// 回数切れ・金額の上限・AI の一時的な失敗で下書きが作れないと、案内が 3 歩目で止まってしまう。
// 案内の中に限り、用意した見本の項目を下書きに入れて 4 歩目以降へ進める。見本であることは画面と項目にはっきり出す。
// 案内の外（ふつうの操作）では使わない（DraftFromTalkButton が、案内の 3 歩目にいるときだけ呼ぶ）。
// 単体テストは tests/unit/sample-draft.test.ts

import type { DraftItem } from "@/lib/ai/contracts";
import type { DemoScene } from "@/lib/types/database";
import { bazaarDate, formatJapaneseDate, ptaDueDate, salesDueDate } from "./tourSamples";

/** 見本に切り替えた理由 */
export type SampleReason = "count" | "cost" | "failed";

/** 見本の下書きの画面に出す一言（理由ごと） */
export const SAMPLE_NOTE: Record<SampleReason, string> = {
  count: "AI の回数を使い切ったため、見本の下書きを表示しています。",
  cost: "AI の今日の上限に達したため、見本の下書きを表示しています。",
  failed: "AI が一時的に使えなかったため、見本の下書きを表示しています。",
};

/** 項目の本文に入れる一言（反映したあとの一覧でも、見本だと分かるように） */
export const SAMPLE_ITEM_BODY = "使い方の案内の見本です（AI は使っていません）。";

/**
 * AI の API の失敗から、見本に切り替える理由を決める。切り替えないもの（入力の誤り・ログイン切れ・権限なしなど）は null。
 * status が null はサーバーにつながらなかったとき
 */
export function sampleReasonOf(status: number | null, message: string): SampleReason | null {
  if (status === null) return "failed";
  if (status === 429) return /回数|回まで/.test(message) ? "count" : "cost";
  // 501 は「まだ使えない（準備中）」なので切り替えない
  if (status >= 500 && status !== 501) return "failed";
  return null;
}

/** 日付を YYYY-MM-DD に（その日の日付のまま。時差でずらさない） */
function isoDate(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function pair(decision: string, task: string, due: Date): DraftItem[] {
  return [
    { op: "add", kind: "decision", title: decision, body: SAMPLE_ITEM_BODY, source_message_ids: [] },
    { op: "add", kind: "task", title: task, body: SAMPLE_ITEM_BODY, source_message_ids: [], due_date: isoDate(due) },
  ];
}

/** 場面ごとの見本の下書き（案内の 2 歩目で入れておく見本の発言と同じ中身。決まったこと 1 つと、やること 1 つ） */
export function sampleDraftItems(scene: DemoScene | null, today: Date = new Date()): DraftItem[] {
  switch (scene) {
    case "sales":
      return pair("A 社への提案書は、導入事例を先に見せる 3 部構成にする", "提案書の下書きを作る（営業）", salesDueDate(today));
    case "pta":
      return pair(
        `バザーは ${formatJapaneseDate(bazaarDate(today))}に体育館で開く`,
        "出店の募集のお知らせを配る（役員）",
        ptaDueDate(today),
      );
    case "dev":
      return pair("データのバックアップは、毎日 1 回、自動で取る", "バックアップから戻す手順を書く", salesDueDate(today));
    default:
      return pair("次の打ち合わせは毎週火曜の 10 時にする", "打ち合わせの案内を送る", today);
  }
}

// ---- 見本に切り替えたことを、話し合いごとにこのタブに覚える（反映のお願いの画面と案内の吹き出しで使う） ----

const storageKey = (branchId: string) => `branchchat:sample-draft:${branchId}`;

export function rememberSampleDraft(branchId: string, reason: SampleReason): void {
  try {
    window.sessionStorage.setItem(storageKey(branchId), reason);
  } catch {
    // 覚えられなくても、見本の一言が反映のお願いの画面に出ないだけ（項目の本文には残る）
  }
}

/** AI で下書きを作り直したら、見本の印は外す */
export function forgetSampleDraft(branchId: string): void {
  try {
    window.sessionStorage.removeItem(storageKey(branchId));
  } catch {
    // 何もしない
  }
}

/** 覚えた理由の一言。見本でなければ null */
export function readSampleDraftNote(branchId: string): string | null {
  try {
    const raw = window.sessionStorage.getItem(storageKey(branchId));
    return raw === "count" || raw === "cost" || raw === "failed" ? SAMPLE_NOTE[raw] : null;
  } catch {
    return null;
  }
}

/** 反映のお願いの画面の URL から、話し合いの id（それ以外の画面は null） */
export function branchIdOfMergePath(pathname: string | null): string | null {
  const m = /^\/projects\/[^/]+\/branches\/([^/]+)\/merge\/?$/.exec(pathname ?? "");
  return m ? m[1] : null;
}

/** 案内の吹き出しの「AI が作った」を、見本のときの言い方にする */
export function sampleAwareText(text: string): string {
  return text.replace("AI が作った下書きです。", "見本の下書きです（AI は使っていません）。").replace("AI が作った下の項目", "下の見本の項目");
}
