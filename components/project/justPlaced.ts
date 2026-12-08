// 「いま決まったことに載った項目」を、プロジェクトの画面へ渡す（sessionStorage を使う）。
// - 反映した直後・「決まったことにする」の直後に書く
// - プロジェクトの画面が 1 回読んだら消す（光らせる・札を出すのは 1 回の訪問の間だけ）
// どの道（自動で移る・パンくず・案内のリンク）でプロジェクトの画面へ来ても届くように、URL ではなくこちらにした。

import type { MergeOp } from "@/lib/types/database";

/** 足した項目（いま載った）か、反映で変えた・終えた項目（いま変わった）か（第9周 K2） */
export type JustKind = "placed" | "changed";

const keyOf = (projectId: string, kind: JustKind) => `branchchat:just-${kind}:${projectId}`;

/** 反映の記録（main_history）を、足した項目と、変えた・終えた項目に分ける（両方にあれば足した方） */
export function splitByOp(rows: readonly { main_item_id: string | null; op: MergeOp }[]): Record<JustKind, string[]> {
  const pick = (match: (op: MergeOp) => boolean) => [
    ...new Set(rows.filter((r) => match(r.op)).map((r) => r.main_item_id).filter((v): v is string => !!v)),
  ];
  const placed = pick((op) => op === "add");
  return { placed, changed: pick((op) => op !== "add").filter((id) => !placed.includes(id)) };
}

/** 渡す（前に書いたものが残っていれば足す） */
export function markJustPlaced(projectId: string, itemIds: string[], kind: JustKind = "placed"): void {
  const ids = itemIds.filter((id) => id.length > 0);
  if (ids.length === 0) return;
  try {
    const before = parseIds(window.sessionStorage.getItem(keyOf(projectId, kind)));
    const merged = [...before, ...ids.filter((id) => !before.includes(id))];
    window.sessionStorage.setItem(keyOf(projectId, kind), JSON.stringify(merged));
  } catch {
    // 覚えられないときは光らせないだけ
  }
}

/** 受け取って消す（無ければ空） */
export function takeJustPlaced(projectId: string, kind: JustKind = "placed"): string[] {
  try {
    const ids = parseIds(window.sessionStorage.getItem(keyOf(projectId, kind)));
    window.sessionStorage.removeItem(keyOf(projectId, kind));
    return ids;
  } catch {
    return [];
  }
}

export function parseIds(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value = JSON.parse(raw) as unknown;
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.length > 0) : [];
  } catch {
    return [];
  }
}

/** 消す（使い方の案内を閉じたとき。案内の最後の歩みの間だけ残していたものを消す） */
export function clearJustPlaced(projectId: string): void {
  try {
    window.sessionStorage.removeItem(keyOf(projectId, "placed"));
    window.sessionStorage.removeItem(keyOf(projectId, "changed"));
  } catch {
    // 消せなくても、次にプロジェクトの画面を開いたときに 1 回出て消えるだけ
  }
}
