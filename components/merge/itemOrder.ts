// 反映のお願いの項目の並び（画面に依らない部分。単体テスト：tests/unit/merge-item-order.test.ts）。
// 第7周 T5：前は「足す・変える・終える」の次を id（ランダム）で並べていたので、開くたびに同じ下書きでも
// 並びが変わり、案内の吹き出しと重なる項目が回ごとに変わった（E2E の accept4 が時々落ちた）。
// 表に作った日時の列が無いので、決まった順にする：足す・変える・終える → 決定・やること・保留 → 題名 → id

import type { MergeRequestItem } from "@/lib/types/database";

const OP_ORDER: Record<MergeRequestItem["op"], number> = { add: 0, update: 1, close: 2 };
const KIND_ORDER: Record<string, number> = { decision: 0, task: 1, pending: 2 };

type Sortable = Pick<MergeRequestItem, "id" | "op" | "kind" | "title">;

export function compareMergeItems(a: Sortable, b: Sortable): number {
  return (
    OP_ORDER[a.op] - OP_ORDER[b.op] ||
    (KIND_ORDER[a.kind ?? ""] ?? 9) - (KIND_ORDER[b.kind ?? ""] ?? 9) ||
    (a.title ?? "").localeCompare(b.title ?? "", "ja") ||
    a.id.localeCompare(b.id)
  );
}
