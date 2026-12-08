// lib/digest.ts の単体テスト（npm run test:unit）

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildDigest,
  DELETED_USER_LABEL,
  describeChangers,
  describeChanges,
  describeMessages,
  formatShortDate,
  LEFT_MEMBER_LABEL,
  resolveChanger,
  summarizeDigest,
  type DigestBranchInput,
  type DigestHistoryInput,
  type DigestInput,
  type DigestItemInput,
  type DigestMergeRequestInput,
} from "../../lib/digest";

// 前回：2026-11-27 23:10（日本時間）
const SINCE = "2026-11-27T14:10:00+00:00";
const BEFORE = "2026-11-27T10:00:00+00:00";
const AFTER1 = "2026-11-28T01:00:00+00:00";
const AFTER2 = "2026-11-28T02:00:00+00:00";

function item(over: Partial<DigestItemInput> & { id: string }): DigestItemInput {
  return {
    kind: "task",
    title: `項目 ${over.id}`,
    status: "open",
    created_at: BEFORE,
    updated_at: BEFORE,
    ...over,
  };
}

function branch(over: Partial<DigestBranchInput> & { id: string }): DigestBranchInput {
  return { title: `ブランチ ${over.id}`, created_at: BEFORE, last_message_at: null, ...over };
}

function mr(over: Partial<DigestMergeRequestInput> & { id: string; branch_id: string }): DigestMergeRequestInput {
  return { status: "draft", created_at: BEFORE, merged_at: null, ...over };
}

function history(over: Partial<DigestHistoryInput> & { main_item_id: string }): DigestHistoryInput {
  return { merge_request_id: null, op: "update", created_at: AFTER1, ...over };
}

function input(over: Partial<DigestInput>): DigestInput {
  return { since: SINCE, mainItems: [], history: [], branches: [], mergeRequests: [], ...over };
}

function ready(d: ReturnType<typeof buildDigest>) {
  if (d.firstVisit) throw new Error("初めての扱いになった");
  return d;
}

test("前回の時刻が無ければ「はじめて」", () => {
  const d = buildDigest(input({ since: null, mainItems: [item({ id: "1", created_at: AFTER1, updated_at: AFTER1 })] }));
  assert.deepEqual(d, { firstVisit: true });
  assert.equal(summarizeDigest(d), "");
});

test("前回の時刻が読めなければ「はじめて」と同じ扱い（全部を新しいと出さない）", () => {
  assert.deepEqual(buildDigest(input({ since: "よめない" })), { firstVisit: true });
});

test("前回より前のものだけなら変化なし", () => {
  const d = ready(
    buildDigest(
      input({
        mainItems: [item({ id: "1" })],
        branches: [branch({ id: "b1", last_message_at: BEFORE })],
        mergeRequests: [mr({ id: "m1", branch_id: "b1", status: "merged", merged_at: BEFORE })],
        history: [history({ main_item_id: "1", created_at: BEFORE })],
      }),
    ),
  );
  assert.equal(d.total, 0);
  assert.equal(summarizeDigest(d), "");
});

test("ちょうど前回の時刻のものは含めない（より後だけ）", () => {
  const d = ready(buildDigest(input({ mainItems: [item({ id: "1", created_at: SINCE, updated_at: SINCE })] })));
  assert.equal(d.total, 0);
});

test("新しい決定事項は「決定」、やること・保留事項は「追加」", () => {
  const d = ready(
    buildDigest(
      input({
        mainItems: [
          item({ id: "1", kind: "decision", created_at: AFTER1, updated_at: AFTER1 }),
          item({ id: "2", kind: "task", created_at: AFTER1, updated_at: AFTER1 }),
          item({ id: "3", kind: "pending", created_at: AFTER2, updated_at: AFTER2 }),
        ],
      }),
    ),
  );
  assert.deepEqual(d.decided.map((c) => c.id), ["1"]);
  // 新しいものが上
  assert.deepEqual(d.added.map((c) => c.id), ["3", "2"]);
  // 作ったあとに直されても「更新」には重ねて出さない
  assert.equal(d.updated.length, 0);
});

test("前からある項目が変われば「更新」。マージでの変更かどうかが分かる", () => {
  const d = ready(
    buildDigest(
      input({
        mainItems: [
          item({ id: "1", updated_at: AFTER1 }),
          item({ id: "2", updated_at: AFTER2, status: "done" }),
        ],
        history: [history({ main_item_id: "2", merge_request_id: "m1", op: "close", created_at: AFTER2 })],
      }),
    ),
  );
  assert.deepEqual(d.updated.map((c) => c.id), ["2", "1"]);
  assert.equal(d.updated[0].viaMerge, true);
  assert.equal(d.updated[0].status, "done");
  assert.equal(d.updated[1].viaMerge, false);
});

test("main_history にだけ記録がある項目も「更新」に出す", () => {
  const d = ready(
    buildDigest(
      input({
        mainItems: [item({ id: "1" })],
        history: [history({ main_item_id: "1", merge_request_id: "m1", created_at: AFTER1 })],
      }),
    ),
  );
  assert.equal(d.updated.length, 1);
  assert.equal(d.updated[0].at, AFTER1);
  assert.equal(d.updated[0].viaMerge, true);
});

test("消えた項目の履歴（main_item_id が null）や、読めていない項目の履歴は出さない", () => {
  const d = ready(
    buildDigest(
      input({
        history: [
          { main_item_id: null, merge_request_id: "m1", op: "update", created_at: AFTER1 },
          history({ main_item_id: "ない項目" }),
        ],
      }),
    ),
  );
  assert.equal(d.total, 0);
});

test("マージ済みは merged_at、マージ待ちは open で作られたもの", () => {
  const d = ready(
    buildDigest(
      input({
        branches: [branch({ id: "b1", title: "料金の相談" }), branch({ id: "b2" })],
        mergeRequests: [
          mr({ id: "m1", branch_id: "b1", status: "merged", created_at: BEFORE, merged_at: AFTER1 }),
          mr({ id: "m2", branch_id: "b2", status: "open", created_at: AFTER2 }),
          mr({ id: "m3", branch_id: "b2", status: "open", created_at: BEFORE }),
          mr({ id: "m4", branch_id: "b2", status: "draft", created_at: AFTER1 }),
          mr({ id: "m5", branch_id: "b2", status: "rejected", created_at: AFTER1 }),
          mr({ id: "m6", branch_id: "ない", status: "merged", merged_at: AFTER2 }),
        ],
      }),
    ),
  );
  assert.deepEqual(d.merged.map((c) => c.id), ["m6", "m1"]);
  assert.equal(d.merged[1].branchTitle, "料金の相談");
  assert.equal(d.merged[0].branchTitle, null);
  assert.deepEqual(d.waiting.map((c) => c.id), ["m2"]);
});

test("新しいブランチと、前からあるブランチの新しい発言（重ねて出さない）", () => {
  const d = ready(
    buildDigest(
      input({
        branches: [
          branch({ id: "b1", created_at: AFTER1, last_message_at: AFTER2 }),
          branch({ id: "b2", created_at: BEFORE, last_message_at: AFTER1 }),
          branch({ id: "b3", created_at: BEFORE, last_message_at: AFTER2 }),
          branch({ id: "b4", created_at: BEFORE, last_message_at: BEFORE }),
        ],
      }),
    ),
  );
  assert.deepEqual(d.newBranches.map((c) => c.id), ["b1"]);
  assert.deepEqual(d.activeBranches.map((c) => c.id), ["b3", "b2"]);
  assert.equal(d.activeBranches[0].at, AFTER2);
});

test("見出しの件数：0 件の種類は出さず、決まった順に並ぶ", () => {
  const d = buildDigest(
    input({
      mainItems: [
        item({ id: "1", kind: "decision", created_at: AFTER1, updated_at: AFTER1 }),
        item({ id: "2", updated_at: AFTER1 }),
        item({ id: "3", updated_at: AFTER2 }),
      ],
      branches: [branch({ id: "b1", created_at: AFTER1 }), branch({ id: "b2" })],
      mergeRequests: [mr({ id: "m1", branch_id: "b2", status: "merged", merged_at: AFTER2 })],
    }),
  );
  assert.equal(summarizeDigest(d), "決定 1・更新 2・反映ずみ 1・新しい話し合い 1");
  assert.equal(ready(d).total, 5);
});

test("時刻の書き方が違っても（Z・+00:00・+09:00）正しく比べる", () => {
  const d = ready(
    buildDigest(
      input({
        since: "2026-11-27T14:10:00Z",
        mainItems: [
          item({ id: "1", updated_at: "2026-11-27T23:11:00+09:00" }),
          item({ id: "2", updated_at: "2026-11-27T23:09:00+09:00" }),
        ],
      }),
    ),
  );
  assert.deepEqual(d.updated.map((c) => c.id), ["1"]);
});

test("同じミリ秒の中でも、マイクロ秒で前回より後なら含める", () => {
  const d = ready(
    buildDigest(
      input({
        since: "2026-11-27T14:10:00.123456+00:00",
        mainItems: [
          item({ id: "1", updated_at: "2026-11-27T14:10:00.123457+00:00" }),
          item({ id: "2", updated_at: "2026-11-27T14:10:00.123456+00:00" }),
          item({ id: "3", updated_at: "2026-11-27T14:10:00.1234+00:00" }),
          item({ id: "4", updated_at: "2026-11-27T14:10:00.2+00:00" }),
        ],
      }),
    ),
  );
  assert.deepEqual(d.updated.map((c) => c.id).sort(), ["1", "4"]);
});

test("マージ待ちの起点は open になった時刻（opened_at）。無ければ created_at", () => {
  const d = ready(
    buildDigest(
      input({
        branches: [branch({ id: "b1" })],
        mergeRequests: [
          // 前回より前に下書きを作り、前回より後に open にした → マージ待ちに出る（時刻は open にした時刻）
          mr({ id: "m1", branch_id: "b1", status: "open", created_at: BEFORE, opened_at: AFTER2 }),
          // 前回より後に作ったが、open にしたのは前回より前（ありえないが念のため）→ 出さない
          mr({ id: "m2", branch_id: "b1", status: "open", created_at: AFTER1, opened_at: BEFORE }),
          // opened_at が空の古い行は created_at で見る
          mr({ id: "m3", branch_id: "b1", status: "open", created_at: AFTER1, opened_at: null }),
          mr({ id: "m4", branch_id: "b1", status: "open", created_at: BEFORE, opened_at: null }),
        ],
      }),
    ),
  );
  assert.deepEqual(
    d.waiting.map((c) => [c.id, c.at]),
    [
      ["m1", AFTER2],
      ["m3", AFTER1],
    ],
  );
});

// ---------------------------------------------------------------
// 変化の中身（担当H）
// ---------------------------------------------------------------

/** main_history の before / after に入る、項目の行の形 */
function snapshot(over: Record<string, string | null>) {
  return {
    id: "1",
    kind: "task",
    title: "リリース日",
    body: "",
    status: "open",
    due_date: null,
    next_review_date: null,
    ball_holder_id: null,
    assignee_id: null,
    ...over,
  };
}

const PROFILES = [
  { id: "u-alice", display_name: "Alice" },
  { id: "u-bob", display_name: "Bob" },
];

test("日付は「12/1」の形", () => {
  assert.equal(formatShortDate("2026-12-01"), "12/1");
  assert.equal(formatShortDate("2026-01-28"), "1/28");
  assert.equal(formatShortDate("よめない"), "よめない");
});

test("更新の行に変わった所が出る（期限・状態・番の人・タイトル）", () => {
  const d = ready(
    buildDigest(
      input({
        profiles: PROFILES,
        mainItems: [item({ id: "1", updated_at: AFTER1 })],
        history: [
          history({
            main_item_id: "1",
            merge_request_id: "m1",
            before: snapshot({ due_date: "2026-12-01", status: "open", ball_holder_id: "u-alice", title: "旧" }),
            after: snapshot({ due_date: "2026-12-08", status: "done", ball_holder_id: "u-bob", title: "新" }),
          }),
        ],
      }),
    ),
  );
  assert.deepEqual(d.updated[0].details, [
    "状態 未完了 → 完了",
    "番の人 Alice → Bob",
    "期限 12/1 → 12/8",
    "タイトルを変更",
  ]);
});

test("値が無いときは「なし」、名前のわからない人は「（不明）」、種類と本文も出す", () => {
  const names = new Map([["u-alice", "Alice"]]);
  assert.deepEqual(
    describeChanges(
      snapshot({ next_review_date: null, ball_holder_id: "u-alice", kind: "pending", body: "前" }),
      snapshot({ next_review_date: "2026-12-03", ball_holder_id: "u-nobody", kind: "decision", body: "後" }),
      names,
    ),
    ["番の人 Alice → （不明）", "見直し日 なし → 12/3", "種類 保留 → 決定", "本文を変更"],
  );
  assert.deepEqual(
    describeChanges(snapshot({ assignee_id: "u-alice" }), snapshot({ assignee_id: null }), names),
    ["担当 Alice → なし"],
  );
  // 追加の記録（before が無い）は比べない
  assert.deepEqual(describeChanges(null, snapshot({}), names), []);
});

test("記録が何件かあれば、最初の before と最後の after を比べる（行って戻った分は出さない）", () => {
  const d = ready(
    buildDigest(
      input({
        profiles: PROFILES,
        mainItems: [item({ id: "1", updated_at: AFTER2 })],
        // わざと新しい順に渡す
        history: [
          history({
            main_item_id: "1",
            manual: true,
            created_at: AFTER2,
            before: snapshot({ ball_holder_id: "u-bob", due_date: "2026-12-08" }),
            after: snapshot({ ball_holder_id: "u-alice", due_date: "2026-12-08" }),
          }),
          history({
            main_item_id: "1",
            merge_request_id: "m1",
            created_at: AFTER1,
            before: snapshot({ ball_holder_id: "u-alice", due_date: "2026-12-01" }),
            after: snapshot({ ball_holder_id: "u-bob", due_date: "2026-12-08" }),
          }),
        ],
      }),
    ),
  );
  assert.deepEqual(d.updated[0].details, ["期限 12/1 → 12/8"]);
  assert.equal(d.updated[0].at, AFTER2);
  // マージでも手でも変わった
  assert.equal(d.updated[0].viaMerge, true);
  assert.equal(d.updated[0].viaManual, true);
});

test("手での変更とマージからを見分ける", () => {
  const d = ready(
    buildDigest(
      input({
        mainItems: [item({ id: "1", updated_at: AFTER1 }), item({ id: "2", updated_at: AFTER2 })],
        history: [
          history({
            main_item_id: "1",
            manual: true,
            before: snapshot({ status: "open" }),
            after: snapshot({ status: "done" }),
          }),
          history({
            main_item_id: "2",
            merge_request_id: "m1",
            manual: false,
            created_at: AFTER2,
            before: snapshot({ status: "open" }),
            after: snapshot({ status: "done" }),
          }),
        ],
      }),
    ),
  );
  const byId = new Map(d.updated.map((c) => [c.id, c]));
  assert.equal(byId.get("1")?.viaManual, true);
  assert.equal(byId.get("1")?.viaMerge, false);
  assert.equal(byId.get("2")?.viaManual, false);
  assert.equal(byId.get("2")?.viaMerge, true);
});

test("記録が無く updated_at だけ新しい項目は、中身なしで出す。新しい項目には中身を付けない", () => {
  const d = ready(
    buildDigest(
      input({
        mainItems: [
          item({ id: "1", updated_at: AFTER1 }),
          item({ id: "2", created_at: AFTER1, updated_at: AFTER2 }),
        ],
        history: [
          history({
            main_item_id: "2",
            manual: true,
            created_at: AFTER2,
            before: snapshot({ status: "open" }),
            after: snapshot({ status: "done" }),
          }),
        ],
      }),
    ),
  );
  assert.deepEqual(d.updated[0].details, []);
  assert.equal(d.updated[0].viaManual, false);
  assert.deepEqual(d.added[0].details, []);
});

test("前回より後に作ってマージ・マージ待ちになったブランチは「新しいブランチ」に出さず、マージの行に印を付ける", () => {
  const d = ready(
    buildDigest(
      input({
        branches: [
          branch({ id: "b2", title: "担当2：リリース日の見直し", created_at: AFTER1, last_message_at: AFTER1 }),
          branch({ id: "b3", title: "担当3：ログの保存先", created_at: AFTER1, last_message_at: AFTER1 }),
          branch({ id: "b4", title: "担当4：決済の相談", created_at: AFTER1, last_message_at: AFTER2 }),
          branch({ id: "b1", title: "担当1：検索の速さ", created_at: BEFORE, last_message_at: AFTER2 }),
        ],
        mergeRequests: [
          mr({ id: "m2", branch_id: "b2", status: "merged", created_at: AFTER1, merged_at: AFTER2 }),
          mr({ id: "m3", branch_id: "b3", status: "open", created_at: AFTER1, opened_at: AFTER1 }),
        ],
      }),
    ),
  );
  // 歩いてみた夜（第2周の確かめ）：5 つの出来事が 5 行になる
  assert.equal(summarizeDigest(d), "反映ずみ 1・確かめ待ち 1・新しい話し合い 1・新しい発言 1");
  assert.equal(d.total, 4);
  assert.deepEqual(d.newBranches.map((c) => c.id), ["b4"]);
  assert.equal(d.merged[0].newBranch, true);
  assert.equal(d.waiting[0].newBranch, true);
});

test("前からあるブランチでも、マージの行があれば「新しい発言」には出さず、発言はマージの行に載せる", () => {
  const d = ready(
    buildDigest(
      input({
        profiles: PROFILES,
        branches: [branch({ id: "b1", created_at: BEFORE, last_message_at: AFTER2 })],
        mergeRequests: [mr({ id: "m1", branch_id: "b1", status: "merged", merged_at: AFTER2 })],
        messages: [
          { branch_id: "b1", user_id: "u-bob", created_at: AFTER1 },
          { branch_id: "b1", user_id: "u-alice", created_at: AFTER2 },
        ],
      }),
    ),
  );
  assert.equal(d.activeBranches.length, 0);
  assert.equal(d.merged[0].newBranch, false);
  assert.deepEqual(d.merged[0].messages, { count: 2, lastSpeaker: "Alice" });
});

test("新しい発言の行に件数と最後に話した人（前回より前の発言は数えない）", () => {
  const d = ready(
    buildDigest(
      input({
        profiles: PROFILES,
        branches: [
          branch({ id: "b1", created_at: BEFORE, last_message_at: AFTER2 }),
          branch({ id: "b2", created_at: BEFORE, last_message_at: AFTER1 }),
          branch({ id: "b3", created_at: AFTER1, last_message_at: AFTER1 }),
        ],
        messages: [
          { branch_id: "b1", user_id: "u-alice", created_at: BEFORE },
          // わざと新しい順に渡す
          { branch_id: "b1", user_id: "u-bob", created_at: AFTER2 },
          { branch_id: "b1", user_id: "u-alice", created_at: AFTER1 },
          { branch_id: "b1", user_id: "u-alice", created_at: AFTER1 },
          { branch_id: "b2", user_id: "u-nobody", created_at: AFTER1 },
          { branch_id: "b3", user_id: "u-alice", created_at: AFTER1 },
        ],
      }),
    ),
  );
  const byId = new Map(d.activeBranches.map((c) => [c.id, c]));
  assert.deepEqual(byId.get("b1")?.messages, { count: 3, lastSpeaker: "Bob" });
  assert.deepEqual(byId.get("b2")?.messages, { count: 1, lastSpeaker: null });
  assert.deepEqual(d.newBranches[0].messages, { count: 1, lastSpeaker: "Alice" });
  assert.equal(describeMessages(byId.get("b1")?.messages ?? null), "3 件・最後は Bob");
  assert.equal(describeMessages(byId.get("b2")?.messages ?? null), "1 件");
});

test("発言を渡さなければ、件数は出さない（行はこれまでどおり出る）", () => {
  const d = ready(buildDigest(input({ branches: [branch({ id: "b1", last_message_at: AFTER1 })] })));
  assert.equal(d.activeBranches.length, 1);
  assert.equal(d.activeBranches[0].messages, null);
  assert.equal(describeMessages(null), "");
});

// 第4周 K：誰が変えたか

const ALICE = { id: "u-alice", display_name: "Alice" };
const BOB = { id: "u-bob", display_name: "Bob" };

test("手での更新は changed_by の人が「Bob が」と出る", () => {
  const d = ready(
    buildDigest(
      input({
        mainItems: [item({ id: "1", updated_at: AFTER1 })],
        history: [history({ main_item_id: "1", manual: true, changed_by: BOB.id })],
        profiles: [ALICE, BOB],
      }),
    ),
  );
  assert.deepEqual(d.updated[0].changedBy, ["Bob"]);
  assert.equal(describeChangers(d.updated[0].changedBy), "Bob が");
});

test("マージでの更新・追加は、そのマージ依頼の merged_by の人", () => {
  const d = ready(
    buildDigest(
      input({
        mainItems: [
          item({ id: "1", updated_at: AFTER1 }),
          item({ id: "2", created_at: AFTER1, updated_at: AFTER1 }),
          item({ id: "3", kind: "decision", created_at: AFTER1, updated_at: AFTER1 }),
        ],
        history: [
          history({ main_item_id: "1", merge_request_id: "m1", changed_by: null }),
          history({ main_item_id: "2", merge_request_id: "m1", op: "add", changed_by: null, before: null }),
          history({ main_item_id: "3", merge_request_id: "m1", op: "add", changed_by: null, before: null }),
        ],
        mergeRequests: [mr({ id: "m1", branch_id: "b1", status: "merged", merged_at: AFTER1, merged_by: ALICE.id })],
        branches: [branch({ id: "b1" })],
        profiles: [ALICE, BOB],
      }),
    ),
  );
  assert.deepEqual(d.updated[0].changedBy, ["Alice"]);
  assert.deepEqual(d.added[0].changedBy, ["Alice"]);
  assert.deepEqual(d.decided[0].changedBy, ["Alice"]);
});

test("手で足した項目は、足した人（op = add の changed_by）", () => {
  const d = ready(
    buildDigest(
      input({
        mainItems: [item({ id: "1", created_at: AFTER1, updated_at: AFTER1 })],
        history: [history({ main_item_id: "1", op: "add", manual: true, changed_by: BOB.id, before: null })],
        profiles: [BOB],
      }),
    ),
  );
  assert.deepEqual(d.added[0].changedBy, ["Bob"]);
});

test("複数の人が変えたら古い順に並べ、同じ人は 1 回だけ", () => {
  const d = ready(
    buildDigest(
      input({
        mainItems: [item({ id: "1", updated_at: AFTER2 })],
        history: [
          history({ main_item_id: "1", manual: true, changed_by: ALICE.id, created_at: AFTER2 }),
          history({ main_item_id: "1", manual: true, changed_by: BOB.id, created_at: AFTER1 }),
          history({ main_item_id: "1", manual: true, changed_by: ALICE.id, created_at: "2026-11-28T03:00:00+00:00" }),
        ],
        profiles: [ALICE, BOB],
      }),
    ),
  );
  assert.deepEqual(d.updated[0].changedBy, ["Bob", "Alice"]);
  assert.equal(describeChangers(d.updated[0].changedBy), "Bob・Alice が");
});

test("退会した人は「（退会したユーザー）」：手での記録で changed_by が null、マージした人が null", () => {
  const d = ready(
    buildDigest(
      input({
        mainItems: [item({ id: "1", updated_at: AFTER1 }), item({ id: "2", updated_at: AFTER1 })],
        history: [
          history({ main_item_id: "1", manual: true, changed_by: null }),
          history({ main_item_id: "2", merge_request_id: "m1", changed_by: null }),
        ],
        mergeRequests: [mr({ id: "m1", branch_id: "b1", status: "merged", merged_at: AFTER1, merged_by: null })],
        profiles: [ALICE],
      }),
    ),
  );
  const byId = new Map(d.updated.map((c) => [c.id, c]));
  assert.deepEqual(byId.get("1")?.changedBy, [DELETED_USER_LABEL]);
  assert.deepEqual(byId.get("2")?.changedBy, [DELETED_USER_LABEL]);
  assert.equal(DELETED_USER_LABEL, "（退会したユーザー）");
});

test("id はあるが名前が読めない人（プロジェクトから外れた人）は「（退出したメンバー）」", () => {
  const d = ready(
    buildDigest(
      input({
        mainItems: [item({ id: "1", updated_at: AFTER1 })],
        history: [history({ main_item_id: "1", manual: true, changed_by: "u-gone" })],
        profiles: [ALICE],
      }),
    ),
  );
  assert.deepEqual(d.updated[0].changedBy, [LEFT_MEMBER_LABEL]);
  assert.equal(LEFT_MEMBER_LABEL, "（退出したメンバー）");
});

test("わからないときは出さない：記録が無い、古い記録、マージ依頼が読めない、名前を読んでいない", () => {
  const d = ready(
    buildDigest(
      input({
        mainItems: [
          item({ id: "no-record", updated_at: AFTER1 }),
          item({ id: "old", updated_at: AFTER1 }),
          item({ id: "unknown-mr", updated_at: AFTER1 }),
        ],
        history: [
          // changed_by の列が無かった頃の記録（manual も changed_by も渡されない）
          history({ main_item_id: "old" }),
          history({ main_item_id: "unknown-mr", merge_request_id: "m-x", changed_by: null }),
        ],
        profiles: [ALICE],
      }),
    ),
  );
  assert.equal(d.updated.length, 3);
  for (const c of d.updated) assert.deepEqual(c.changedBy, [], c.id);
  assert.equal(describeChangers([]), "");

  // profiles を渡さない（名前を読めなかった）ときは、全員が「退出したメンバー」に見えないよう出さない
  const noNames = ready(
    buildDigest(
      input({
        mainItems: [item({ id: "1", updated_at: AFTER1 })],
        history: [history({ main_item_id: "1", manual: true, changed_by: BOB.id })],
      }),
    ),
  );
  assert.deepEqual(noNames.updated[0].changedBy, []);
});

test("前回より前の記録をやった人は出さない", () => {
  const d = ready(
    buildDigest(
      input({
        mainItems: [item({ id: "1", updated_at: AFTER1 })],
        history: [
          history({ main_item_id: "1", manual: true, changed_by: ALICE.id, created_at: BEFORE }),
          history({ main_item_id: "1", manual: true, changed_by: BOB.id, created_at: AFTER1 }),
        ],
        profiles: [ALICE, BOB],
      }),
    ),
  );
  assert.deepEqual(d.updated[0].changedBy, ["Bob"]);
});

test("resolveChanger：changed_by があればマージ依頼より優先", () => {
  const names = new Map([
    [BOB.id, "Bob"],
    [ALICE.id, "Alice"],
  ]);
  const merged = new Map([["m1", ALICE.id]]);
  assert.equal(resolveChanger({ merge_request_id: "m1", changed_by: BOB.id }, merged, names), "Bob");
  assert.equal(resolveChanger({ merge_request_id: "m1", changed_by: null }, merged, names), "Alice");
  assert.equal(resolveChanger({ merge_request_id: null, manual: false, changed_by: null }, merged, names), null);
});

// なりきりの確かめ：マージで変わった行に、依頼した人も出す

test("マージでの変更は、依頼した人とマージした人が違えば「Bob が出した反映のお願いを、Alice が反映」", () => {
  const d = ready(
    buildDigest(
      input({
        mainItems: [
          item({ id: "1", updated_at: AFTER1 }),
          item({ id: "2", kind: "decision", created_at: AFTER1, updated_at: AFTER1 }),
        ],
        history: [
          history({ main_item_id: "1", merge_request_id: "m1", changed_by: null }),
          history({ main_item_id: "2", merge_request_id: "m1", op: "add", changed_by: null, before: null }),
        ],
        mergeRequests: [
          mr({ id: "m1", branch_id: "b1", status: "merged", merged_at: AFTER1, merged_by: ALICE.id, created_by: BOB.id }),
        ],
        branches: [branch({ id: "b1" })],
        profiles: [ALICE, BOB],
      }),
    ),
  );
  assert.deepEqual(d.updated[0].changedBy, [{ requester: "Bob", merger: "Alice" }]);
  assert.equal(describeChangers(d.updated[0].changedBy), "Bob が出した反映のお願いを、Alice が反映");
  assert.equal(describeChangers(d.decided[0].changedBy), "Bob が出した反映のお願いを、Alice が反映");
});

test("依頼した人とマージした人が同じなら「Alice が」だけ", () => {
  const d = ready(
    buildDigest(
      input({
        mainItems: [item({ id: "1", updated_at: AFTER1 })],
        history: [history({ main_item_id: "1", merge_request_id: "m1", changed_by: null })],
        mergeRequests: [
          mr({ id: "m1", branch_id: "b1", status: "merged", merged_at: AFTER1, merged_by: ALICE.id, created_by: ALICE.id }),
        ],
        profiles: [ALICE, BOB],
      }),
    ),
  );
  assert.deepEqual(d.updated[0].changedBy, ["Alice"]);
  assert.equal(describeChangers(d.updated[0].changedBy), "Alice が");
});

test("依頼した人が退会・退出していれば、その表記で出す", () => {
  const d = ready(
    buildDigest(
      input({
        mainItems: [item({ id: "1", updated_at: AFTER1 }), item({ id: "2", updated_at: AFTER1 })],
        history: [
          history({ main_item_id: "1", merge_request_id: "m1", changed_by: null }),
          history({ main_item_id: "2", merge_request_id: "m2", changed_by: null }),
        ],
        mergeRequests: [
          mr({ id: "m1", branch_id: "b1", status: "merged", merged_at: AFTER1, merged_by: ALICE.id, created_by: null }),
          mr({ id: "m2", branch_id: "b2", status: "merged", merged_at: AFTER1, merged_by: null, created_by: "u-gone" }),
        ],
        profiles: [ALICE],
      }),
    ),
  );
  const byId = new Map(d.updated.map((c) => [c.id, c]));
  assert.equal(describeChangers(byId.get("1")?.changedBy ?? []), `${DELETED_USER_LABEL} が出した反映のお願いを、Alice が反映`);
  assert.equal(
    describeChangers(byId.get("2")?.changedBy ?? []),
    `${LEFT_MEMBER_LABEL} が出した反映のお願いを、${DELETED_USER_LABEL} が反映`,
  );
});

test("手での変更とマージが混ざれば、名前は「・」でつなぎ、依頼つきのマージとは「、」で区切る。同じものは 1 回", () => {
  const d = ready(
    buildDigest(
      input({
        mainItems: [item({ id: "1", updated_at: AFTER2 })],
        history: [
          history({ main_item_id: "1", manual: true, changed_by: ALICE.id, created_at: AFTER1 }),
          history({ main_item_id: "1", merge_request_id: "m1", changed_by: null, created_at: AFTER1 }),
          history({ main_item_id: "1", merge_request_id: "m1", changed_by: null, created_at: AFTER2 }),
        ],
        mergeRequests: [
          mr({ id: "m1", branch_id: "b1", status: "merged", merged_at: AFTER2, merged_by: ALICE.id, created_by: BOB.id }),
        ],
        profiles: [ALICE, BOB],
      }),
    ),
  );
  assert.equal(d.updated[0].changedBy.length, 2);
  assert.equal(describeChangers(d.updated[0].changedBy), "Alice が、Bob が出した反映のお願いを、Alice が反映");
  assert.equal(
    describeChangers(["Bob", "Carol", { requester: "Dave", merger: "Alice" }, "Eve"]),
    "Bob・Carol が、Dave が出した反映のお願いを、Alice が反映、Eve が",
  );
});

test("resolveChanger：依頼した人を渡さなければ、今までどおりマージした人だけ", () => {
  const names = new Map([
    [BOB.id, "Bob"],
    [ALICE.id, "Alice"],
  ]);
  const merged = new Map([["m1", ALICE.id]]);
  assert.equal(resolveChanger({ merge_request_id: "m1", changed_by: null }, merged, names), "Alice");
  assert.deepEqual(
    resolveChanger({ merge_request_id: "m1", changed_by: null }, merged, names, new Map([["m1", BOB.id]])),
    { requester: "Bob", merger: "Alice" },
  );
  // 2 人とも退会して表記が同じなら 1 つ
  assert.equal(
    resolveChanger({ merge_request_id: "m1", changed_by: null }, new Map([["m1", null]]), names, new Map([["m1", null]])),
    DELETED_USER_LABEL,
  );
});

test("決定の行には状態（未完了・完了）を出さない（やること・保留は出す。第9周 K2）", () => {
  const names = new Map<string, string>();
  assert.deepEqual(
    describeChanges(
      snapshot({ kind: "decision", status: "open", due_date: null }),
      snapshot({ kind: "decision", status: "done", due_date: "2026-12-08" }),
      names,
    ),
    ["期限 なし → 12/8"],
  );
  assert.deepEqual(
    describeChanges(snapshot({ kind: "pending", status: "open" }), snapshot({ kind: "pending", status: "done" }), names),
    ["状態 未完了 → 完了"],
  );
});
