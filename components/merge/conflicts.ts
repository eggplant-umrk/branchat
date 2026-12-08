// ぶつかり（コンフリクト）と、先に反映された変更をまとめる（第7周 PB）
// DB の関数 merge_request_conflicts・merge_request_changed_since（migration 0029）の行を、画面に出す形にする。
// 反映は止めない（知らせるだけ）。理由は docs/decisions.md。単体テストは tests/unit/conflicts.test.ts

import type { Json, MergeOp, MergeRequestChangedSince, MergeRequestConflict, MergeRequestStatus } from "@/lib/types/database";
import type { FieldDiff } from "@/lib/beforeAfter";
import { shownChanges } from "@/components/history/historyLogic";

/** ぶつかりの 1 件：同じ項目を変えよう・終えようとしている反映のお願い */
export type ConflictEntry = {
  mergeRequestId: string;
  branchId: string;
  branchTitle: string;
  status: MergeRequestStatus;
  ops: MergeOp[];
  isCurrent: boolean;
};

/** 項目 1 つごとのぶつかり */
export type ConflictGroup = {
  mainItemId: string;
  title: string;
  entries: ConflictEntry[];
};

/** 先に反映された変更の 1 件 */
export type ChangedSinceEntry = {
  mainItemId: string;
  title: string;
  op: MergeOp;
  changedAt: string;
  /** どの話し合いの反映で変わったか（直接の書き換えなら null） */
  byBranchTitle: string | null;
  byMergeRequestId: string | null;
  /** 変えた種類：反映（マージ）・直接の変更・変更の取り消し（リバート） */
  via: ChangedVia;
  /**
   * 何が変わったか（変わった欄の前と後。第8周 H3）。変わった記録の画面と同じ計算（shownChanges）。
   * 記録の中身が読めなかったときは空
   */
  changes: FieldDiff[];
};

/** 変わった記録（main_history）の前と後の中身 */
export type HistorySnapshot = { before: Json | null; after: Json | null };

export type ChangedVia = "merge" | "direct" | "revert";

const UNKNOWN_TITLE = "（題名の読めない項目）";
const UNKNOWN_BRANCH = "（題名の読めない話し合い）";

/**
 * ぶつかりの行を、項目ごとにまとめる。
 * currentId を渡したときは、その反映のお願いが入っている項目だけを返す（反映のお願いの画面で使う）。
 */
export function groupConflicts(
  rows: MergeRequestConflict[],
  itemTitles: ReadonlyMap<string, string>,
  branchTitles: ReadonlyMap<string, string>,
  currentId?: string | null,
): ConflictGroup[] {
  const groups = new Map<string, ConflictGroup>();
  for (const row of rows) {
    let group = groups.get(row.main_item_id);
    if (!group) {
      group = { mainItemId: row.main_item_id, title: itemTitles.get(row.main_item_id) ?? UNKNOWN_TITLE, entries: [] };
      groups.set(row.main_item_id, group);
    }
    let entry = group.entries.find((e) => e.mergeRequestId === row.merge_request_id);
    if (!entry) {
      entry = {
        mergeRequestId: row.merge_request_id,
        branchId: row.branch_id,
        branchTitle: branchTitles.get(row.branch_id) ?? UNKNOWN_BRANCH,
        status: row.status,
        ops: [],
        isCurrent: row.merge_request_id === currentId,
      };
      group.entries.push(entry);
    }
    if (!entry.ops.includes(row.op)) entry.ops.push(row.op);
  }
  const list = [...groups.values()].filter((g) => g.entries.length >= 2);
  const scoped = currentId ? list.filter((g) => g.entries.some((e) => e.isCurrent)) : list;
  for (const g of scoped) {
    // 今見ている反映のお願いを先に、あとは話し合いの題名の順
    g.entries.sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || a.branchTitle.localeCompare(b.branchTitle, "ja"));
  }
  return scoped.sort((a, b) => a.title.localeCompare(b.title, "ja"));
}

/** ぶつかりのある反映のお願いの id（一覧の印に使う） */
export function conflictingRequestIds(rows: MergeRequestConflict[]): Set<string> {
  return new Set(groupConflicts(rows, new Map(), new Map()).flatMap((g) => g.entries.map((e) => e.mergeRequestId)));
}

/**
 * 先に反映された変更の行に、項目と話し合いの題名と、変えた種類を付ける（古い順）。
 * revertHistoryIds：変更の取り消し（main_history.reverts_history_id がある記録）の id
 * snapshots：記録の id → 前と後の中身（何が変わったかを出すため。無ければ changes は空）
 */
export function toChangedSince(
  rows: MergeRequestChangedSince[],
  itemTitles: ReadonlyMap<string, string>,
  branchTitleByRequest: ReadonlyMap<string, string>,
  revertHistoryIds: ReadonlySet<string> = new Set(),
  snapshots: ReadonlyMap<string, HistorySnapshot> = new Map(),
): ChangedSinceEntry[] {
  return [...rows]
    .sort((a, b) => a.changed_at.localeCompare(b.changed_at))
    .map((row): ChangedSinceEntry => ({
      mainItemId: row.main_item_id,
      title: itemTitles.get(row.main_item_id) ?? UNKNOWN_TITLE,
      op: row.op,
      changedAt: row.changed_at,
      byMergeRequestId: row.by_merge_request_id,
      byBranchTitle: row.by_merge_request_id
        ? (branchTitleByRequest.get(row.by_merge_request_id) ?? UNKNOWN_BRANCH)
        : null,
      via: row.by_merge_request_id ? "merge" : revertHistoryIds.has(row.history_id) ? "revert" : "direct",
      changes: changesOf(row.op, snapshots.get(row.history_id)),
    }));
}

function changesOf(op: MergeOp, snapshot: HistorySnapshot | undefined): FieldDiff[] {
  if (!snapshot) return [];
  return shownChanges({ op, before: snapshot.before, after: snapshot.after });
}
