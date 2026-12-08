// components/merge/itemOrder.ts（反映のお願いの項目の並び）の単体テスト

import assert from "node:assert/strict";
import { test } from "node:test";
import { compareMergeItems } from "@/components/merge/itemOrder";

type Op = "add" | "update" | "close";
type Kind = "decision" | "task" | "pending" | null;
const item = (id: string, op: Op, kind: Kind, title: string | null) => ({ id, op, kind, title });

test("項目は 足す・変える・終える → 決定・やること・保留 → 題名 → id の決まった順（id の並びに依らない）", () => {
  const items = [
    item("f", "close", null, null),
    item("a", "add", "task", "二件目"),
    item("e", "update", null, null),
    item("b", "add", "decision", "決定"),
    item("c", "add", "task", "一件目"),
    item("d", "add", "pending", "保留"),
  ];
  const sorted = [...items].sort(compareMergeItems).map((i) => i.id);
  assert.equal(sorted[0], "b");
  assert.deepEqual(sorted.slice(3), ["d", "e", "f"]);
  // 入れる順を変えても同じ並び（id がランダムでも、開くたびに変わらない）
  assert.deepEqual([...items].reverse().sort(compareMergeItems).map((i) => i.id), sorted);
  // 題名が同じなら id
  assert.ok(compareMergeItems(item("x", "add", "task", "同じ"), item("y", "add", "task", "同じ")) < 0);
});
