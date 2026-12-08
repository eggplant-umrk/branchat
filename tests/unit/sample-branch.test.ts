// components/project/sampleBranch.ts（見本の話し合いの選び方）の単体テスト

import assert from "node:assert/strict";
import { test } from "node:test";
import { pickSampleBranch } from "@/components/project/sampleBranch";

const now = new Date("2026-11-28T12:00:00Z");
const b = (id: string, state: "discussing" | "merge_pending" | "merged" | "closed" | "stale", at: string) => ({
  id,
  state,
  last_message_at: at,
  created_at: "2026-11-01T00:00:00Z",
});

test("話し合い中で止まっていないもののうち、いちばん新しく動いたもの", () => {
  const list = [
    b("old", "discussing", "2026-11-27T00:00:00Z"),
    b("new", "discussing", "2026-11-28T10:00:00Z"),
    b("pending", "merge_pending", "2026-11-28T11:00:00Z"),
    b("idle", "discussing", "2026-11-01T00:00:00Z"),
  ];
  assert.equal(pickSampleBranch(list, now)?.id, "new");
});

test("話し合い中が無ければ一覧でいちばん新しいもの、空なら null", () => {
  const list = [b("m", "merged", "2026-11-20T00:00:00Z"), b("p", "merge_pending", "2026-11-27T00:00:00Z")];
  assert.equal(pickSampleBranch(list, now)?.id, "p");
  assert.equal(pickSampleBranch([], now), null);
});
