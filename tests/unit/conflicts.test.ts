// 反映のお願いの一覧・ぶつかり（第7周 PB）の単体テスト（npm run test:unit）
// components/merge/conflicts.ts と、新しく画面に出した言葉の言い換え（lib/words.ts）

import { test } from "node:test";
import assert from "node:assert/strict";
import { conflictingRequestIds, groupConflicts, toChangedSince } from "@/components/merge/conflicts";
import type { MergeRequestConflict } from "@/lib/types/database";
import { toWords } from "@/lib/words";

const X = "item-x";
const Y = "item-y";
const rows: MergeRequestConflict[] = [
  { main_item_id: X, merge_request_id: "mr-1", merge_request_item_id: "i-1", op: "update", status: "open", branch_id: "b-1" },
  { main_item_id: X, merge_request_id: "mr-2", merge_request_item_id: "i-2", op: "close", status: "draft", branch_id: "b-2" },
  { main_item_id: X, merge_request_id: "mr-2", merge_request_item_id: "i-3", op: "update", status: "draft", branch_id: "b-2" },
  // Y は 1 件だけ（DB の関数は返さないが、来ても数えない）
  { main_item_id: Y, merge_request_id: "mr-3", merge_request_item_id: "i-4", op: "update", status: "open", branch_id: "b-3" },
];
const itemTitles = new Map([[X, "料金を決める"], [Y, "別の項目"]]);
const branchTitles = new Map([["b-1", "料金の相談 1"], ["b-2", "料金の相談 2"], ["b-3", "別の相談"]]);

test("ぶつかりを項目ごとにまとめ、どの反映のお願いがどう変えるかを持つ", () => {
  const groups = groupConflicts(rows, itemTitles, branchTitles);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].title, "料金を決める");
  assert.deepEqual(
    groups[0].entries.map((e) => [e.branchTitle, e.ops.join("・"), e.status]),
    [["料金の相談 1", "update", "open"], ["料金の相談 2", "close・update", "draft"]],
  );
});

test("今見ている反映のお願いを渡すと、それが入っている項目だけを、今のものを先にして返す", () => {
  const groups = groupConflicts(rows, itemTitles, branchTitles, "mr-2");
  assert.equal(groups.length, 1);
  assert.equal(groups[0].entries[0].mergeRequestId, "mr-2");
  assert.equal(groups[0].entries[0].isCurrent, true);
  assert.deepEqual(groupConflicts(rows, itemTitles, branchTitles, "mr-3"), []);
});

test("一覧の印：ぶつかりのある反映のお願いの id", () => {
  assert.deepEqual([...conflictingRequestIds(rows)].sort(), ["mr-1", "mr-2"]);
  assert.equal(conflictingRequestIds([]).size, 0);
});

test("先に反映された変更：古い順に並べ、どの話し合いの反映か（直接なら null）を付ける", () => {
  const list = toChangedSince(
    [
      { main_item_id: X, history_id: "h-2", by_merge_request_id: null, op: "update", changed_at: "2026-11-29T02:00:00Z" },
      { main_item_id: X, history_id: "h-1", by_merge_request_id: "mr-1", op: "close", changed_at: "2026-11-29T01:00:00Z" },
    ],
    itemTitles,
    new Map([["mr-1", "料金の相談 1"]]),
  );
  assert.deepEqual(
    list.map((c) => [c.title, c.op, c.byBranchTitle]),
    [["料金を決める", "close", "料金の相談 1"], ["料金を決める", "update", null]],
  );
  // 取り消しの記録を渡さなければ、反映のお願いの無い変更は直接の変更
  assert.deepEqual(list.map((c) => c.via), ["merge", "direct"]);
});

test("先に変わった種類を書き分ける：反映（マージ）・直接の変更・変更の取り消し（リバート）", () => {
  const list = toChangedSince(
    [
      { main_item_id: X, history_id: "h-1", by_merge_request_id: "mr-1", op: "update", changed_at: "2026-11-29T01:00:00Z" },
      { main_item_id: X, history_id: "h-2", by_merge_request_id: null, op: "update", changed_at: "2026-11-29T02:00:00Z" },
      { main_item_id: X, history_id: "h-3", by_merge_request_id: null, op: "update", changed_at: "2026-11-29T03:00:00Z" },
    ],
    itemTitles,
    new Map([["mr-1", "料金の相談 1"]]),
    new Set(["h-3"]),
  );
  assert.deepEqual(list.map((c) => c.via), ["merge", "direct", "revert"]);
});

test("新しく出した言葉：既定はそのまま、エンジニアモードでは対応表どおり", () => {
  const cases: [string, string][] = [
    ["反映のお願いの一覧", "PR の一覧"],
    ["進めているもの（下書き・確かめ待ち）", "オープン（ドラフト・レビュー待ち）"],
    ["進めているもの・反映ずみ・見送りを並べて見る", "オープン・マージ済み・クローズを並べて見る"],
    ["進めている反映のお願いはありません。", "オープン中の PR はありません。"],
    ["ぶつかりがあります", "コンフリクトがあります"],
    ["ぶつかりあり", "コンフリクトあり"],
    ["決まったことが先に変わっています", "main が先に変わっています"],
    ["は直接の変更で変えられました", "は直接の変更で変えられました"],
    ["は変更の取り消しで元に戻されました", "はリバートで元に戻されました"],
    ["の反映で変えられました", "のマージで変えられました"],
    ["それでも反映する", "それでもマージする"],
    ["見送り", "クローズ"],
  ];
  for (const [plain, engineer] of cases) {
    assert.equal(toWords(plain, "plain"), plain);
    assert.equal(toWords(plain, "engineer"), engineer);
  }
});
