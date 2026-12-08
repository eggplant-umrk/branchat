// components/project/unread.ts（話し合いの一覧の「新しい発言 n 件」）の単体テスト

import assert from "node:assert/strict";
import { test } from "node:test";
import { totalUnread, unreadByBranch, unreadLabel } from "@/components/project/unread";
import { toWords } from "@/lib/words";

test("DB の行を話し合いの id から引ける形にする。0 件・おかしな数・行が無いときは入れない", () => {
  assert.deepEqual(
    unreadByBranch([
      { branch_id: "a", unread: 3 },
      { branch_id: "b", unread: 0 },
      { branch_id: "c", unread: Number.NaN },
    ]),
    { a: 3 },
  );
  assert.deepEqual(unreadByBranch([]), {});
  assert.deepEqual(unreadByBranch(null), {});
});

test("新しい発言が無ければ印を出さない", () => {
  assert.equal(unreadLabel(undefined), null);
  assert.equal(unreadLabel(0), null);
  assert.equal(unreadLabel(-1), null);
});

test("数はそのまま出し、99 を超えたら「99+」にする", () => {
  assert.deepEqual(unreadLabel(1), { shown: "新しい発言 1 件", full: "新しい発言 1 件" });
  assert.deepEqual(unreadLabel(99), { shown: "新しい発言 99 件", full: "新しい発言 99 件" });
  assert.deepEqual(unreadLabel(100), { shown: "新しい発言 99+ 件", full: "新しい発言 99 件以上" });
});

test("合計：一覧に出ている話し合いの分だけ足す。無ければ 0（1 行を出さない）。100 以上は「99+」", () => {
  const branches = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.equal(totalUnread(branches, { a: 2, c: 3, other: 9 }), 5);
  assert.equal(unreadLabel(totalUnread(branches, {})), null);
  assert.equal(totalUnread([], { a: 2 }), 0);
  assert.equal(unreadLabel(totalUnread(branches, { a: 60, b: 39 }))!.shown, "新しい発言 99 件");
  assert.equal(unreadLabel(totalUnread(branches, { a: 60, b: 40 }))!.shown, "新しい発言 99+ 件");
});

test("エンジニアモード：発言は「根拠の発言」と同じく発言のまま（コミットと呼ばない）", () => {
  const label = unreadLabel(3)!;
  assert.equal(toWords(label.full, "engineer"), "新しい発言 3 件");
  assert.equal(toWords(label.shown, "engineer"), "新しい発言 3 件");
});
