// components/project/branchOrder.ts（話し合いの一覧の並び）の単体テスト

import assert from "node:assert/strict";
import { test } from "node:test";
import { firstBranch, groupBranches } from "@/components/project/branchOrder";
import type { BranchState } from "@/lib/types/database";

const now = new Date("2026-11-28T12:00:00Z");
const b = (id: string, state: BranchState, at: string | null) => ({
  id,
  state,
  last_message_at: at,
  created_at: "2026-11-25T00:00:00Z",
});

test("状態ごとの欄の順（話し合い中が先）で、欄の中は新しく動いたものが上。発言なしは作った時刻で並ぶ", () => {
  const list = [
    b("merged", "merged", "2026-11-28T11:30:00Z"),
    b("pending", "merge_pending", "2026-11-28T11:00:00Z"),
    b("empty", "discussing", null),
    b("old", "discussing", "2026-11-24T00:00:00Z"),
    b("new", "discussing", "2026-11-28T10:00:00Z"),
  ];
  assert.deepEqual(
    groupBranches(list, now).map((g) => [g.state, g.list.map((x) => x.id)]),
    [
      ["discussing", ["new", "empty", "old"]],
      ["merge_pending", ["pending"]],
      ["merged", ["merged"]],
    ],
  );
  assert.equal(firstBranch(list, now)?.id, "new");
  // もとの配列は並べ替えない
  assert.equal(list[0].id, "merged");
});

test("止まっているものがあれば、その欄が先頭", () => {
  const list = [
    b("new", "discussing", "2026-11-28T10:00:00Z"),
    b("idle", "discussing", "2026-11-01T00:00:00Z"),
    b("stale", "stale", "2026-11-02T00:00:00Z"),
  ];
  assert.deepEqual(
    groupBranches(list, now).map((g) => [g.state, g.list.map((x) => x.id)]),
    [
      ["stale", ["stale", "idle"]],
      ["discussing", ["new"]],
    ],
  );
  assert.equal(firstBranch(list, now)?.id, "stale");
});

test("話し合いが無ければ欄も無く、1 つ目は null", () => {
  assert.deepEqual(groupBranches([], now), []);
  assert.equal(firstBranch([], now), null);
});
