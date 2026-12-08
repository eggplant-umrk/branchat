// 「AI で下書き」の結果を merge_request_items の行にする（画面の部品から外に出して、単体テストできるようにした）

import type { DraftItem } from "@/lib/ai/contracts";
import { MAIN_ITEM_KIND_LABEL, type MergeRequestItem, type TablesInsert } from "@/lib/types/database";
import { needsConclusion } from "@/components/items/conclusion";
import type { TargetOption } from "./MergeItemForm";

export type DraftRow = TablesInsert<"merge_request_items">;

/**
 * AI の下書きを merge_request_items の行にする。形が合わないもの（対象が別プロジェクトなど）は外す。
 * 完了（close）の下書きは本文を結論として入れる。対象が決定・保留で本文（= 結論）が無ければ、
 * DB が受け付けない（conclusion_required）ので外す（対象の種類がわからないときは外さず、DB に任せる）。
 * 決まりは supabase/migrations/20261128000015_conclusion.sql の add_candidates_to_draft と同じ
 */
export function toInsertRows(
  drafts: DraftItem[],
  mergeRequestId: string,
  targets: (Pick<TargetOption, "id"> & Partial<Pick<TargetOption, "kind">>)[],
  branchMessageIds: Set<string>,
): { rows: DraftRow[]; skipped: number } {
  const targetIds = new Set(targets.map((t) => t.id));
  const kindById = new Map(targets.map((t) => [t.id, t.kind]));
  const rows: DraftRow[] = [];
  let skipped = 0;
  for (const d of drafts) {
    const title = d.title?.trim().slice(0, 200) || null;
    const sourceIds = (Array.isArray(d.source_message_ids) ? d.source_message_ids : []).filter((sid) =>
      branchMessageIds.has(sid),
    );
    if (d.op === "add") {
      if (!d.kind || !(d.kind in MAIN_ITEM_KIND_LABEL) || !title) {
        skipped += 1;
        continue;
      }
      rows.push({
        merge_request_id: mergeRequestId,
        op: "add",
        kind: d.kind,
        title,
        body: d.body?.trim() ?? "",
        source_message_ids: sourceIds,
      });
    } else if (d.op === "update" || d.op === "close") {
      if (!d.target_main_item_id || !targetIds.has(d.target_main_item_id)) {
        skipped += 1;
        continue;
      }
      const conclusion = d.op === "close" ? d.body?.trim().slice(0, 2000) || null : null;
      if (d.op === "close" && !conclusion && needsConclusion(kindById.get(d.target_main_item_id))) {
        skipped += 1;
        continue;
      }
      rows.push({
        conclusion,
        merge_request_id: mergeRequestId,
        op: d.op,
        target_main_item_id: d.target_main_item_id,
        kind: d.op === "update" && d.kind && d.kind in MAIN_ITEM_KIND_LABEL ? d.kind : null,
        title: d.op === "update" ? title : null,
        body: d.op === "update" && d.body?.trim() ? d.body.trim() : null,
        source_message_ids: sourceIds,
      });
    } else {
      skipped += 1;
    }
  }
  return { rows, skipped };
}

type ItemKeySource = Pick<MergeRequestItem, "op" | "target_main_item_id" | "title">;

/** 同じ内容かを見る鍵：op・対象の項目・タイトル（前後の空白と、続く空白の数の違いは無視する） */
export function draftItemKey(item: Pick<DraftRow, "op" | "target_main_item_id" | "title">): string {
  const title = (item.title ?? "").trim().replace(/\s+/g, " ");
  return JSON.stringify([item.op, item.target_main_item_id ?? null, title]);
}

/**
 * すでにある項目と同じ内容（op・対象・タイトル）の行と、下書きの中で重なった行を外す。
 * 「AI で下書き」を何度押しても、同じ項目が二重に足されないようにするため
 */
export function dropDuplicateRows(
  rows: DraftRow[],
  existing: ItemKeySource[],
): { rows: DraftRow[]; duplicates: number } {
  const seen = new Set(existing.map(draftItemKey));
  const kept: DraftRow[] = [];
  let duplicates = 0;
  for (const row of rows) {
    const key = draftItemKey(row);
    if (seen.has(key)) {
      duplicates += 1;
      continue;
    }
    seen.add(key);
    kept.push(row);
  }
  return { rows: kept, duplicates };
}
