// 決まったこと全体の変わった記録（第7周）の計算の単体テスト（npm run test:unit）
// components/history/historyLogic.ts

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  changedFields,
  describeHandOff,
  entryKind,
  matchesFilter,
  revertErrorMessage,
  revertState,
  shownChanges,
  type HistoryLike,
} from "@/components/history/historyLogic";

const item = (over: Record<string, string | null>) => ({
  kind: "task",
  title: "見積もりを出す",
  body: "",
  status: "open",
  conclusion: null,
  assignee_id: null,
  due_date: null,
  ball_holder_id: null,
  next_review_date: null,
  ...over,
});

const h = (over: Partial<HistoryLike> & { id: string }): HistoryLike => ({
  main_item_id: "item-1",
  op: "update",
  before: item({}),
  after: item({ status: "done" }),
  created_at: "2026-11-29T01:00:00Z",
  reverts_history_id: null,
  ...over,
});

test("変わった列：変更は前と後で違う列だけ、追加は値のある列", () => {
  assert.deepEqual(
    changedFields(h({ id: "a" })).map((c) => c.field),
    ["status"],
  );
  const add = changedFields({ op: "add", before: null, after: item({ body: "本文" }) }).map((c) => c.field);
  assert.deepEqual(add, ["kind", "title", "body", "status"]);
  // 古い記録で結論の列が無くても、null と空は同じとみなす
  assert.deepEqual(changedFields({ op: "update", before: { title: "a" }, after: { title: "a", conclusion: "" } }), []);
});

test("画面に出す変わった列：決定には状態を出さない（やること・保留は出す）", () => {
  const decision = shownChanges({ op: "add", before: null, after: item({ kind: "decision" }) }).map((c) => c.field);
  assert.deepEqual(decision, ["kind", "title"]);
  const task = shownChanges({ op: "add", before: null, after: item({}) }).map((c) => c.field);
  assert.deepEqual(task, ["kind", "title", "status"]);
  const pending = shownChanges(h({ id: "p", before: item({ kind: "pending" }), after: item({ kind: "pending", status: "done" }) }));
  assert.deepEqual(pending.map((c) => c.field), ["status"]);
});

test("取り消せるか：いちばん新しい変更だけ。追加・置き換え・取り消し済み・項目が消えたものは出し分ける", () => {
  const add = h({ id: "add", op: "add", before: null, after: item({}), created_at: "2026-11-29T00:00:00Z" });
  const first = h({ id: "first", created_at: "2026-11-29T01:00:00Z" });
  const second = h({ id: "second", created_at: "2026-11-29T02:00:00Z", before: item({ status: "done" }), after: item({ status: "done", title: "新" }) });
  const other = h({ id: "other", main_item_id: "item-2", created_at: "2026-11-29T03:00:00Z" });
  const all = [other, second, first, add];
  assert.equal(revertState(add, all), "not_revertible");
  assert.equal(revertState(first, all), "changed_after");
  assert.equal(revertState(second, all), "ok");
  assert.equal(revertState(other, all), "ok", "ほかの項目の変更は関係ない");

  const revertOfSecond = h({ id: "rev", reverts_history_id: "second", created_at: "2026-11-29T04:00:00Z" });
  const all2 = [revertOfSecond, ...all];
  assert.equal(revertState(second, all2), "reverted");
  assert.equal(revertState(revertOfSecond, all2), "ok", "取り消しも取り消せる（やり直し）");

  const supersede = h({ id: "sup", op: "close", after: item({ status: "superseded" }) });
  assert.equal(revertState(supersede, [supersede]), "not_revertible");
  const missing = h({ id: "gone", main_item_id: null });
  assert.equal(revertState(missing, [missing]), "item_missing");
});

test("絞り込み：言葉・種類・人", () => {
  const e = h({ id: "a", before: item({ kind: "pending", title: "料金を決める" }), after: item({ kind: "pending", title: "料金を決める", status: "done", conclusion: "月額にする" }) });
  const extra = { words: ["料金を決める", "料金の話し合い"], who: "u1" };
  assert.equal(entryKind(e), "pending");
  assert.ok(matchesFilter(e, { text: "", kind: "", person: "" }, extra));
  assert.ok(matchesFilter(e, { text: "月額", kind: "", person: "" }, extra), "結論からも探す");
  assert.ok(matchesFilter(e, { text: "話し合い 料金", kind: "", person: "" }, extra), "空白で区切ると全部を含むもの");
  assert.ok(!matchesFilter(e, { text: "年額", kind: "", person: "" }, extra));
  assert.ok(matchesFilter(e, { text: "", kind: "pending", person: "" }, extra));
  assert.ok(!matchesFilter(e, { text: "", kind: "task", person: "" }, extra));
  assert.ok(matchesFilter(e, { text: "", kind: "", person: "u1" }, extra));
  assert.ok(!matchesFilter(e, { text: "", kind: "", person: "u2" }, extra));
});

test("絞り込み：反映のお願いからの記録は、出した人でも反映した人でも合う（第8周）", () => {
  const e = h({ id: "b" });
  const extra = { words: [], who: ["pm", "sales"] as const };
  assert.ok(matchesFilter(e, { text: "", kind: "", person: "pm" }, extra));
  assert.ok(matchesFilter(e, { text: "", kind: "", person: "sales" }, extra));
  assert.ok(!matchesFilter(e, { text: "", kind: "", person: "other" }, extra));
});

test("出した人 → 反映した人の言い方（第8周）", () => {
  assert.deepEqual(describeHandOff("営業", "PM", false, false), {
    kind: "pair",
    requester: "営業",
    merger: "PM",
    mergedVerb: "が確かめて反映",
  });
  const engineer = describeHandOff("営業", "PM", false, true);
  assert.equal(engineer.kind === "pair" && engineer.mergedVerb, "がマージ");
  assert.deepEqual(describeHandOff("PM", "PM", true, false), { kind: "single", merger: "PM" }, "同じ人なら 1 人");
  assert.deepEqual(describeHandOff(undefined, "PM", false, false), { kind: "single", merger: "PM" }, "出した人が分からない");
  assert.deepEqual(
    describeHandOff("（退会したユーザー）", "（退会したユーザー）", false, false),
    { kind: "single", merger: "（退会したユーザー）" },
    "言い方が同じなら 1 つに",
  );
});

test("取り消しのエラーを日本語にする（ほかのエラーは null）", () => {
  assert.match(revertErrorMessage("changed_after") ?? "", /さらに変わっている/);
  assert.match(revertErrorMessage("not_owner") ?? "", /管理する人だけ/);
  assert.match(revertErrorMessage("already_reverted") ?? "", /もう取り消して/);
  assert.match(revertErrorMessage("person_not_member") ?? "", /メンバーではない/);
  assert.equal(revertErrorMessage("something_else"), null);
  // 画面の言葉に git の言葉を入れない
  for (const code of ["changed_after", "not_owner", "already_reverted", "cannot_revert_add", "cannot_revert_supersede", "person_not_member", "item_missing", "not_found"]) {
    const m = revertErrorMessage(code) ?? "";
    for (const w of ["main", "マージ", "PR", "コミット", "リバート"]) assert.ok(!m.includes(w), `${m} に ${w}`);
  }
});
