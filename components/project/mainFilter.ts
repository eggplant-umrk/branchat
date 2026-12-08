// 「決まったこと」の一覧の検索と絞り込み（第7周）。画面の中だけ：今読み込んでいる項目の中で絞る。
// 単体テストは tests/unit/main-filter.test.ts

import type { MainItem, MainItemKind, MainItemStatus } from "@/lib/types/database";

/** 担当の「担当なし」を表す値（ユーザーの id とぶつからない） */
export const NO_ASSIGNEE = "__none__";

export type MainFilter = {
  /** 言葉（空白で区切ると、すべてを含むもの） */
  q: string;
  /** 空なら全部 */
  kind: MainItemKind | "";
  /** 空なら全部。NO_ASSIGNEE なら担当なし。ほかはユーザーの id */
  assignee: string;
  /** 空なら全部 */
  status: MainItemStatus | "";
};

export const EMPTY_FILTER: MainFilter = { q: "", kind: "", assignee: "", status: "" };

/** 全角・半角と大文字・小文字の違いを無くす */
function normalize(text: string): string {
  return text.normalize("NFKC").toLowerCase();
}

/** 何か絞り込みが入っているか（言葉は空白だけなら入っていない扱い） */
export function isFilterActive(filter: MainFilter): boolean {
  return filter.q.trim() !== "" || filter.kind !== "" || filter.assignee !== "" || filter.status !== "";
}

/** 1 件が絞り込みに当てはまるか。言葉は題名・本文・結論から探す */
export function matchesFilter(item: MainItem, filter: MainFilter): boolean {
  if (filter.kind && item.kind !== filter.kind) return false;
  if (filter.status && item.status !== filter.status) return false;
  if (filter.assignee) {
    if (filter.assignee === NO_ASSIGNEE ? item.assignee_id !== null : item.assignee_id !== filter.assignee) {
      return false;
    }
  }
  const words = normalize(filter.q).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = normalize([item.title, item.body ?? "", item.conclusion ?? ""].join("\n"));
  return words.every((w) => haystack.includes(w));
}

/** 絞り込みに当てはまる項目だけを、並びを変えずに返す */
export function filterMainItems(items: MainItem[], filter: MainFilter): MainItem[] {
  if (!isFilterActive(filter)) return items;
  return items.filter((item) => matchesFilter(item, filter));
}
