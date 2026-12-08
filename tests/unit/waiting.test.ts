// lib/waiting.ts の単体テスト（npm run test:unit）

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildWaitingList,
  CHANGED_SINCE_MARK,
  WAITING_HINT,
  countOverdue,
  describeItemBranch,
  formatDaysAgo,
  describeWaiting,
  formatWaitingDays,
  jstCalendarDaysSince,
  summarizeItemBranches,
  waitingActionLabel,
  waitingDaysSince,
  waitingTitle,
  type WaitingInput,
} from "../../lib/waiting";
import { toWords } from "../../lib/words";

// 今：2026-11-28 12:00（日本時間 21:00）
const NOW = new Date("2026-11-28T12:00:00Z");
const P = "project-1";
const ME = "user-me";
const OTHER = "user-other";

type Item = WaitingInput["mainItems"][number];
type Request = WaitingInput["mergeRequests"][number];

function item(id: string, over: Partial<Item> = {}): Item {
  return {
    id,
    project_id: P,
    kind: "pending",
    title: `項目${id}`,
    status: "open",
    ball_holder_id: ME,
    next_review_date: null,
    due_date: null,
    updated_at: "2026-11-27T12:00:00Z",
    ...over,
  };
}

function request(id: string, over: Partial<Request> = {}): Request {
  return {
    id,
    branch_id: "branch-1",
    status: "open",
    created_at: "2026-11-27T12:00:00Z",
    ...over,
  };
}

const BRANCHES: WaitingInput["branches"] = [
  { id: "branch-1", project_id: P, title: "料金の議論" },
  { id: "branch-2", project_id: P, title: "画面の議論" },
  { id: "branch-x", project_id: "project-2", title: "よそのブランチ" },
];

function input(over: Partial<WaitingInput> = {}): WaitingInput {
  return {
    projectId: P,
    userId: ME,
    isOwner: true,
    mainItems: [],
    mergeRequests: [],
    branches: BRANCHES,
    ...over,
  };
}

test("自分が番の人の未完了の main 項目だけが入る", () => {
  const list = buildWaitingList(
    input({
      mainItems: [
        item("a"),
        item("b", { ball_holder_id: OTHER }),
        item("c", { ball_holder_id: null }),
        item("d", { status: "done" }),
        item("e", { status: "superseded" }),
        item("f", { project_id: "project-2" }),
      ],
    }),
    NOW,
  );
  assert.deepEqual(
    list.map((e) => e.id),
    ["a"],
  );
  assert.equal(list[0].action, "decide");
  assert.equal(list[0].type, "main_item");
  assert.equal(list[0].href, `/projects/${P}/items/a`);
  assert.equal(list[0].itemKind, "pending");
  assert.equal(list[0].branchId, null);
});

test("種類（決定事項・やること・保留事項）に関係なく入る", () => {
  const list = buildWaitingList(
    input({
      mainItems: [item("a", { kind: "decision" }), item("b", { kind: "task" }), item("c")],
    }),
    NOW,
  );
  assert.equal(list.length, 3);
});

test("owner なら open のマージ依頼が入り、リンクはマージ依頼の画面", () => {
  const list = buildWaitingList(input({ mergeRequests: [request("m1")] }), NOW);
  assert.equal(list.length, 1);
  assert.equal(list[0].type, "merge_request");
  assert.equal(list[0].action, "merge");
  assert.equal(list[0].title, "「料金の議論」の反映のお願い");
  assert.equal(list[0].branchId, "branch-1");
  assert.equal(list[0].href, `/projects/${P}/branches/branch-1/merge`);
  assert.equal(list[0].reviewOverdue, false);
  assert.equal(list[0].dueOverdue, false);
});

test("waitingTitle：反映のお願いは題名の外側だけを言い換える（題名は人が書いた文なのでそのまま）", () => {
  const list = buildWaitingList(
    input({
      mainItems: [item("a", { title: "反映のお願いの決まったこと" })],
      mergeRequests: [request("m1", { created_at: "2026-11-26T12:00:00Z" })],
      branches: [{ id: "branch-1", project_id: P, title: "決まったことの反映のお願い" }],
    }),
    NOW,
  );
  const engineer = (s: string) => toWords(s, "engineer");
  const [merge, mainItem] = list;
  assert.equal(waitingTitle(merge), "「決まったことの反映のお願い」の反映のお願い");
  assert.equal(waitingTitle(merge, (s) => toWords(s, "plain")), "「決まったことの反映のお願い」の反映のお願い");
  assert.equal(waitingTitle(merge, engineer), "「決まったことの反映のお願い」の PR");
  // main 項目の題名は言い換えない
  assert.equal(waitingTitle(mainItem, engineer), "反映のお願いの決まったこと");
});

test("owner でなければマージ依頼は入らない", () => {
  const list = buildWaitingList(
    input({ isOwner: false, mainItems: [item("a")], mergeRequests: [request("m1")] }),
    NOW,
  );
  assert.deepEqual(
    list.map((e) => e.key),
    ["item:a"],
  );
});

test("open 以外のマージ依頼・よそのプロジェクトのもの・ブランチが分からないものは入らない", () => {
  const list = buildWaitingList(
    input({
      mergeRequests: [
        request("draft", { status: "draft" }),
        request("merged", { status: "merged" }),
        request("rejected", { status: "rejected" }),
        request("other", { branch_id: "branch-x" }),
        request("unknown", { branch_id: "branch-?" }),
        request("ok", { branch_id: "branch-2" }),
      ],
    }),
    NOW,
  );
  assert.deepEqual(
    list.map((e) => e.id),
    ["ok"],
  );
});

test("待たせている時間の長い順：main 項目は updated_at、マージ依頼は created_at で混ぜて並ぶ", () => {
  const list = buildWaitingList(
    input({
      mainItems: [
        item("new", { updated_at: "2026-11-28T11:00:00Z" }),
        item("old", { updated_at: "2026-11-10T00:00:00Z" }),
      ],
      mergeRequests: [request("mid", { created_at: "2026-11-20T00:00:00Z" })],
    }),
    NOW,
  );
  assert.deepEqual(
    list.map((e) => e.key),
    ["item:old", "merge:mid", "item:new"],
  );
  assert.deepEqual(
    list.map((e) => e.waitingDays),
    [18, 8, 0],
  );
});

test("マージ依頼は open になった時刻が渡されればそれを起点にする", () => {
  const list = buildWaitingList(
    input({
      mainItems: [item("a", { updated_at: "2026-11-25T00:00:00Z" })],
      mergeRequests: [
        request("m1", { created_at: "2026-11-01T00:00:00Z", opened_at: "2026-11-27T00:00:00Z" }),
      ],
    }),
    NOW,
  );
  assert.deepEqual(
    list.map((e) => e.key),
    ["item:a", "merge:m1"],
  );
  assert.equal(list[1].since, "2026-11-27T00:00:00Z");
  assert.equal(list[1].waitingDays, 1);
});

test("同じ時刻なら題名の順、時刻が読めないものは最後", () => {
  const list = buildWaitingList(
    input({
      mainItems: [
        item("x", { title: "い", updated_at: "壊れた時刻" }),
        item("b", { title: "う", updated_at: "2026-11-20T00:00:00Z" }),
        item("a", { title: "あ", updated_at: "2026-11-20T00:00:00Z" }),
      ],
    }),
    NOW,
  );
  assert.deepEqual(
    list.map((e) => e.id),
    ["a", "b", "x"],
  );
  assert.equal(list[2].waitingDays, 0);
});

test("見直し日・期限を過ぎたものに印（日本時間で判定、今日はまだ過ぎていない）", () => {
  const list = buildWaitingList(
    input({
      mainItems: [
        item("review", { next_review_date: "2026-11-27", updated_at: "2026-11-01T00:00:00Z" }),
        item("today", { next_review_date: "2026-11-28", updated_at: "2026-11-02T00:00:00Z" }),
        item("due", { kind: "task", due_date: "2026-11-01", updated_at: "2026-11-03T00:00:00Z" }),
        item("none", { updated_at: "2026-11-04T00:00:00Z" }),
      ],
    }),
    NOW,
  );
  const byId = new Map(list.map((e) => [e.id, e]));
  assert.equal(byId.get("review")?.reviewOverdue, true);
  assert.equal(byId.get("review")?.dueOverdue, false);
  assert.equal(byId.get("today")?.reviewOverdue, false);
  assert.equal(byId.get("due")?.dueOverdue, true);
  assert.equal(byId.get("none")?.reviewOverdue, false);
  assert.equal(countOverdue(list), 2);
});

test("日本時間で日付が変わった直後は、前日の見直し日が過ぎた扱いになる", () => {
  // 2026-11-28 15:30 UTC = 日本時間 11-29 00:30
  const justAfterMidnight = new Date("2026-11-28T15:30:00Z");
  const list = buildWaitingList(
    input({ mainItems: [item("a", { next_review_date: "2026-11-28" })] }),
    justAfterMidnight,
  );
  assert.equal(list[0].reviewOverdue, true);
});

test("U2 の場面：保留 3 件（自分 2・他人 1、うち 1 件は見直し日が昨日）→ 自分の 2 件だけ、1 件に印", () => {
  const list = buildWaitingList(
    input({
      isOwner: false,
      mainItems: [
        item("p1", { next_review_date: "2026-11-27" }),
        item("p2", { updated_at: "2026-11-26T00:00:00Z" }),
        item("p3", { ball_holder_id: OTHER }),
      ],
    }),
    NOW,
  );
  assert.deepEqual(
    list.map((e) => e.id),
    ["p2", "p1"],
  );
  assert.deepEqual(
    list.map((e) => e.reviewOverdue),
    [false, true],
  );
});

test("何も無ければ空の一覧", () => {
  assert.deepEqual(buildWaitingList(input(), NOW), []);
});

test("渡した配列を並べ替えで壊さない", () => {
  const items = [
    item("new", { updated_at: "2026-11-28T00:00:00Z" }),
    item("old", { updated_at: "2026-11-01T00:00:00Z" }),
  ];
  buildWaitingList(input({ mainItems: items }), NOW);
  assert.deepEqual(
    items.map((i) => i.id),
    ["new", "old"],
  );
});

test("waitingDaysSince：切り捨て、未来の時刻は 0、読めない時刻は 0", () => {
  assert.equal(waitingDaysSince("2026-11-27T12:00:01Z", NOW), 0);
  assert.equal(waitingDaysSince("2026-11-27T12:00:00Z", NOW), 1);
  assert.equal(waitingDaysSince("2026-11-21T00:00:00Z", NOW), 7);
  assert.equal(waitingDaysSince("2026-12-01T00:00:00Z", NOW), 0);
  assert.equal(waitingDaysSince("?", NOW), 0);
});

test("describeWaiting：期限・見直し日を過ぎたものだけ「待たせています」、それより前は「番が来て ○日」（受け入れ第4回）", () => {
  assert.equal(describeWaiting({ waitingDays: 10, dueOverdue: false, reviewOverdue: false }), "番が来て 10日");
  assert.equal(describeWaiting({ waitingDays: 0, dueOverdue: false, reviewOverdue: false }), "番が来たばかり");
  assert.equal(describeWaiting({ waitingDays: 10, dueOverdue: true, reviewOverdue: false }), "10日待たせています");
  assert.equal(describeWaiting({ waitingDays: 3, dueOverdue: false, reviewOverdue: true }), "3日待たせています");
});

test("formatWaitingDays：0 日は「1日未満」", () => {
  assert.equal(formatWaitingDays(0), "1日未満");
  assert.equal(formatWaitingDays(1), "1日");
  assert.equal(formatWaitingDays(12), "12日");
});

// 第4周 K：その項目から切ったブランチの印

type BranchRow = WaitingInput["branches"][number];

function branch(id: string, over: Partial<BranchRow> = {}): BranchRow {
  return {
    id,
    project_id: P,
    title: `ブランチ${id}`,
    parent_main_item_id: "a",
    created_at: "2026-11-26T00:00:00Z",
    last_message_at: null,
    state: "discussing",
    ...over,
  };
}

test("項目から切ったブランチがあれば、行に印といちばん新しいブランチへのリンクが付く", () => {
  const list = buildWaitingList(
    input({
      isOwner: false,
      mainItems: [item("a"), item("b")],
      branches: [
        ...BRANCHES,
        branch("old", { created_at: "2026-11-20T00:00:00Z", last_message_at: "2026-11-25T09:00:00Z" }),
        branch("new", { created_at: "2026-11-26T00:00:00Z", last_message_at: "2026-11-26T10:00:00Z" }),
      ],
    }),
    NOW,
  );
  const a = list.find((e) => e.id === "a");
  assert.ok(a?.branch);
  assert.equal(a.branch.count, 2);
  assert.equal(a.branch.latestBranchId, "new");
  assert.equal(a.branch.latestBranchTitle, "ブランチnew");
  assert.equal(a.branch.latestBranchHref, `/projects/${P}/branches/new`);
  // 最後の発言は、切ったブランチ全部の中でいちばん新しいもの（11/26 10:00 → 2 日前）
  assert.equal(a.branch.lastMessageAt, "2026-11-26T10:00:00Z");
  assert.equal(a.branch.lastMessageDaysAgo, 2);
  // ブランチを切っていない項目には付かない
  assert.equal(list.find((e) => e.id === "b")?.branch, null);
});

test("最後の発言は、いちばん新しいブランチでなくても全部の中で新しいものを使う", () => {
  const list = buildWaitingList(
    input({
      isOwner: false,
      mainItems: [item("a")],
      branches: [
        branch("old", { created_at: "2026-11-20T00:00:00Z", last_message_at: "2026-11-28T11:00:00Z" }),
        branch("new", { created_at: "2026-11-27T00:00:00Z", last_message_at: null }),
      ],
    }),
    NOW,
  );
  assert.equal(list[0].branch?.latestBranchId, "new");
  assert.equal(list[0].branch?.lastMessageDaysAgo, 0);
});

test("ほかの項目・ほかのプロジェクト・親の無いブランチは印に数えない。マージ依頼の行には付かない", () => {
  const list = buildWaitingList(
    input({
      mainItems: [item("a")],
      mergeRequests: [request("m1", { branch_id: "branch-1" })],
      branches: [
        ...BRANCHES,
        branch("other-item", { parent_main_item_id: "zzz" }),
        branch("other-project", { project_id: "project-2" }),
        branch("no-parent", { parent_main_item_id: null }),
      ],
    }),
    NOW,
  );
  assert.equal(list.find((e) => e.id === "a")?.branch, null);
  assert.equal(list.find((e) => e.id === "m1")?.branch, null);
});

test("発言がまだ無いブランチだけなら、最後の発言は null", () => {
  const list = buildWaitingList(
    input({ isOwner: false, mainItems: [item("a")], branches: [branch("x")] }),
    NOW,
  );
  assert.equal(list[0].branch?.lastMessageAt, null);
  assert.equal(list[0].branch?.lastMessageDaysAgo, null);
});

test("作られた時刻が同じなら id の順で後ろのもの、読めない時刻は後回し", () => {
  const branches = [
    branch("b1", { created_at: "2026-11-26T00:00:00Z" }),
    branch("b2", { created_at: "2026-11-26T00:00:00Z" }),
    branch("broken", { created_at: "壊れた時刻" }),
  ];
  const info = summarizeItemBranches(P, branches, NOW).get("a");
  assert.equal(info?.latestBranchId, "b2");
  assert.equal(info?.count, 3);
});

test("ブランチの情報を渡さない（古い読み込み）なら印は付かない", () => {
  const list = buildWaitingList(input({ isOwner: false, mainItems: [item("a")] }), NOW);
  assert.equal(list[0].branch, null);
});

test("describeItemBranch：「ブランチあり（最後の発言 ○日前）」、0 日は「今日」、発言なし、複数本", () => {
  const base = {
    count: 1,
    latestBranchId: "x",
    latestBranchTitle: "x",
    latestBranchHref: "/x",
    lastMessageAt: "2026-11-25T00:00:00Z",
  };
  assert.equal(describeItemBranch({ ...base, lastMessageDaysAgo: 3 }), "話し合いあり（最後の発言 3日前）");
  assert.equal(describeItemBranch({ ...base, lastMessageDaysAgo: 0 }), "話し合いあり（最後の発言 今日）");
  assert.equal(
    describeItemBranch({ ...base, lastMessageAt: null, lastMessageDaysAgo: null }),
    "話し合いあり（まだ発言なし）",
  );
  assert.equal(describeItemBranch({ ...base, count: 2, lastMessageDaysAgo: 1 }), "話し合いあり 2 件（最後の発言 1日前）");
  assert.equal(formatDaysAgo(0), "今日");
  assert.equal(formatDaysAgo(5), "5日前");
});

test("「ブランチあり」は議論中・マージ待ち・放置のブランチだけ数え、マージ済み・クローズは数えない", () => {
  const branches = [
    branch("d", { state: "discussing", created_at: "2026-11-20T00:00:00Z" }),
    branch("p", { state: "merge_pending", created_at: "2026-11-21T00:00:00Z" }),
    branch("s", { state: "stale", created_at: "2026-11-22T00:00:00Z" }),
    branch("m", { state: "merged", created_at: "2026-11-27T00:00:00Z", last_message_at: "2026-11-28T11:00:00Z" }),
    branch("c", { state: "closed", created_at: "2026-11-27T01:00:00Z" }),
  ];
  const info = summarizeItemBranches(P, branches, NOW).get("a");
  assert.equal(info?.count, 3);
  // いちばん新しいのは放置のブランチ（マージ済み・クローズは選ばない）
  assert.equal(info?.latestBranchId, "s");
  // マージ済みのブランチの発言は、最後の発言にも使わない
  assert.equal(info?.lastMessageAt, null);
});

test("マージ済み・クローズのブランチしか無ければ、印は付かない", () => {
  const list = buildWaitingList(
    input({
      isOwner: false,
      mainItems: [item("a")],
      branches: [branch("m", { state: "merged" }), branch("c", { state: "closed" })],
    }),
    NOW,
  );
  assert.equal(list[0].branch, null);
});

test("jstCalendarDaysSince：日本時間の暦の日付の差で数える", () => {
  // 今：日本時間 11/28 00:30。昨夜 23:30（1 時間前）の発言は「1日前」
  const justAfterMidnight = new Date("2026-11-27T15:30:00Z");
  assert.equal(jstCalendarDaysSince("2026-11-27T14:30:00Z", justAfterMidnight), 1);
  // 同じ日本時間の日の 0:10 は「今日」
  assert.equal(jstCalendarDaysSince("2026-11-27T15:10:00Z", justAfterMidnight), 0);
  // 今：日本時間 11/28 21:00。日本時間 11/28 00:05（UTC では前の日の 11/27）は「今日」
  assert.equal(jstCalendarDaysSince("2026-11-27T15:05:00Z", NOW), 0);
  // 日本時間 11/27 08:59（UTC では 11/26）は 1 日前
  assert.equal(jstCalendarDaysSince("2026-11-26T23:59:00Z", NOW), 1);
  // 未来・読めない時刻は 0
  assert.equal(jstCalendarDaysSince("2026-12-01T00:00:00Z", NOW), 0);
  assert.equal(jstCalendarDaysSince("壊れた時刻", NOW), 0);
});

test("「最後の発言 ○日前」は日本時間の暦で数える（日付をまたいだ直後の発言は 1日前）", () => {
  const justAfterMidnight = new Date("2026-11-27T15:30:00Z");
  const info = summarizeItemBranches(
    P,
    [branch("x", { created_at: "2026-11-20T00:00:00Z", last_message_at: "2026-11-27T14:30:00Z" })],
    justAfterMidnight,
  ).get("a");
  assert.equal(info?.lastMessageDaysAgo, 1);
  assert.equal(info && describeItemBranch(info), "話し合いあり（最後の発言 1日前）");
});

test("ボタンの文言：やることは「項目を見る」、決定・保留は「決める」、反映のお願いは「反映する」", () => {
  assert.equal(waitingActionLabel({ action: "decide", itemKind: "task" }), "項目を見る");
  assert.equal(waitingActionLabel({ action: "decide", itemKind: "decision" }), "決める");
  assert.equal(waitingActionLabel({ action: "decide", itemKind: "pending" }), "決める");
  assert.equal(waitingActionLabel({ action: "merge", itemKind: null }), "反映する");
});

// ---------------------------------------------------------------
// 第8周 H1：担当のやることと、先に変わった反映のお願いも数える
// ---------------------------------------------------------------

test("担当が自分の未完了のやることが入る（番の人がほかの人・空でも）。決定・保留は担当だけでは入らない", () => {
  const list = buildWaitingList(
    input({
      mainItems: [
        item("t1", { kind: "task", ball_holder_id: OTHER, assignee_id: ME }),
        item("t2", { kind: "task", ball_holder_id: null, assignee_id: ME }),
        item("t3", { kind: "task", ball_holder_id: OTHER, assignee_id: ME, status: "done" }),
        item("t4", { kind: "task", ball_holder_id: OTHER, assignee_id: OTHER }),
        item("t5", { kind: "task", ball_holder_id: OTHER, assignee_id: ME, project_id: "project-2" }),
        item("d1", { kind: "decision", ball_holder_id: OTHER, assignee_id: ME }),
      ],
    }),
    NOW,
  );
  assert.deepEqual(list.map((e) => e.id).sort(), ["t1", "t2"]);
  assert.equal(list[0].action, "decide");
  assert.equal(waitingActionLabel(list[0]), "項目を見る");
  assert.equal(list[0].href, `/projects/${P}/items/${list[0].id}`);
});

test("番の人と担当が両方自分のやることは 1 行（同じ項目が 2 回渡されても 1 行）", () => {
  const both = item("t1", { kind: "task", ball_holder_id: ME, assignee_id: ME });
  const list = buildWaitingList(input({ mainItems: [both, both] }), NOW);
  assert.equal(list.length, 1);
  assert.equal(list[0].key, "item:t1");
});

test("自分が出した open の反映のお願いで、先に変わったものは owner でなくても入る（「確かめる」・待たせ始めは先に変わった時刻）", () => {
  const list = buildWaitingList(
    input({
      isOwner: false,
      mergeRequests: [
        request("m1", { created_by: ME }),
        request("m2", { created_by: ME, branch_id: "branch-2" }),
        request("m3", { created_by: OTHER }),
        request("m4", { created_by: ME, status: "merged" }),
        request("m5", { created_by: ME, branch_id: "branch-x" }),
      ],
      changedSinceByRequest: new Map([
        ["m1", "2026-11-26T12:00:00Z"],
        ["m3", "2026-11-26T12:00:00Z"],
        ["m4", "2026-11-26T12:00:00Z"],
        ["m5", "2026-11-26T12:00:00Z"],
      ]),
    }),
    NOW,
  );
  assert.deepEqual(
    list.map((e) => e.id),
    ["m1"],
  );
  assert.equal(list[0].type, "merge_request");
  assert.equal(list[0].action, "recheck");
  assert.equal(waitingActionLabel(list[0]), "確かめる");
  assert.equal(list[0].changedSince, true);
  assert.equal(list[0].since, "2026-11-26T12:00:00Z");
  assert.equal(list[0].waitingDays, 2);
  assert.equal(list[0].href, `/projects/${P}/branches/branch-1/merge`);
  assert.equal(list[0].title, "「料金の議論」の反映のお願い");
});

test("先に変わったものが無ければ、owner でない人の反映のお願いは入らない（今のまま）", () => {
  const list = buildWaitingList(input({ isOwner: false, mergeRequests: [request("m1", { created_by: ME })] }), NOW);
  assert.deepEqual(list, []);
});

test("owner：先に変わったものは、だれが出したものでも「反映する」の 1 行に印だけ付ける（第9周 K2）", () => {
  const list = buildWaitingList(
    input({
      mergeRequests: [
        request("m1", { created_by: ME }),
        request("m2", { created_by: OTHER, branch_id: "branch-2" }),
        request("m3", { created_by: OTHER }),
      ],
      changedSinceByRequest: new Map([
        ["m1", "2026-11-26T12:00:00Z"],
        ["m2", "2026-11-26T12:00:00Z"],
      ]),
    }),
    NOW,
  );
  assert.equal(list.length, 3);
  const m1 = list.find((e) => e.id === "m1");
  const m2 = list.find((e) => e.id === "m2");
  assert.equal(m1?.action, "merge");
  assert.equal(m1?.changedSince, true);
  assert.equal(m2?.action, "merge");
  assert.equal(m2?.changedSince, true);
  // 待たせ始めの時刻は、今までどおり確かめ待ちになった時刻（先に変わった時刻ではない）
  assert.notEqual(m2?.since, "2026-11-26T12:00:00Z");
  assert.equal(list.find((e) => e.id === "m3")?.changedSince, undefined);
});

test("エンジニアモード：見出しの一言・印・行の言葉がそろう（番・担当・やることは言い換えない）", () => {
  assert.equal(toWords(WAITING_HINT, "engineer"), "あなたが動く番のもの");
  assert.equal(toWords(CHANGED_SINCE_MARK, "engineer"), "main が先に変わっています");
  assert.equal(toWords("確かめる", "engineer"), "確かめる");
  assert.equal(toWords("項目を見る", "engineer"), "項目を見る");
  assert.equal(
    waitingTitle({ type: "merge_request", title: "x", branchTitle: "料金の議論" }, (s) => toWords(s, "engineer")),
    "「料金の議論」の PR",
  );
});
