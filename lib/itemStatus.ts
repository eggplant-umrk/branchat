// 項目の状態（未完了・完了・置き換え済み）の見せ方。単体テスト：tests/unit/item-status.test.ts

import { MAIN_ITEM_STATUS_LABEL, type MainItem } from "@/lib/types/database";

/**
 * 題名の後ろに付ける「（未完了）」。決定には未完了・完了を出さない（決まったことが未完了に見えるため。第9周）。
 * 置き換え済みは、種類によらず出す（決まったことの一覧と同じ）
 */
export function statusSuffix({ kind, status }: Pick<MainItem, "kind" | "status">): string {
  if (kind === "decision" && status !== "superseded") return "";
  return `（${MAIN_ITEM_STATUS_LABEL[status]}）`;
}
