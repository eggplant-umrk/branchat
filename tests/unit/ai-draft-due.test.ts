// AI が期限の欄を埋め忘れたときの、受け取る側の補い（due_text・タイトルと本文・根拠の行）の単体テスト。偽の応答だけを使う。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  MEETING_CANDIDATES_SCHEMA,
  MEETING_CANDIDATES_SYSTEM,
  buildRefTable,
  dueFromSourceLines,
  parseDueText,
  sanitizeDraftItems,
  type PromptMember,
  type PromptMessage,
} from "@/lib/ai/draft";

// 2026-11-28 は土曜日
const TODAY = "2026-11-28";
const MSG = "11111111-1111-4111-8111-111111111111";
const MEMBERS: PromptMember[] = [{ id: "u-1", name: "利用者" }];

const MINUTES = [
  "【議事録】11/27 運営委員会（会長 佐藤・副会長 鈴木・会計 高橋・書記 伊藤）",
  "・会計から：今年度の残りは約 8 万円（報告のみ）",
  "・もちつき大会のテントが足りない件は、自治会から 2 張り借りることにした。会長が 12/10 までに自治会長に頼む",
  "・次回の運営委員会は 12/9（水）19 時から、図書室で",
].join("\n");
const TRANSCRIPT = [
  "佐藤（会長）",
  "00:04:02",
  "では、テントは自治会から 2 張り借りることにして、私から自治会長さんに 12 月 10 日までに頼んでおきます。",
].join("\n");

function refsFor(body: string) {
  const messages: PromptMessage[] = [{ id: MSG, body, author: "利用者" }];
  return buildRefTable(messages, [], MEMBERS);
}

describe("parseDueText：期限の言い方を日付にする", () => {
  test("月/日・月日・年月日", () => {
    assert.equal(parseDueText("12/10 まで", TODAY), "2026-12-10");
    assert.equal(parseDueText("12/4（金）までに", TODAY), "2026-12-04");
    assert.equal(parseDueText("12 月 10 日までに", TODAY), "2026-12-10");
    assert.equal(parseDueText("１２月１０日まで", TODAY), "2026-12-10");
    assert.equal(parseDueText("2027年3月3日まで", TODAY), "2027-03-03");
  });
  test("年が無い日付は、今日より後でいちばん近い日（今日より前なら来年）", () => {
    assert.equal(parseDueText("1/15 まで", TODAY), "2027-01-15");
    assert.equal(parseDueText("11/28 まで", TODAY), "2027-11-28");
  });
  test("明日・曜日（今日は土曜日）", () => {
    assert.equal(parseDueText("明日まで", TODAY), "2026-11-29");
    assert.equal(parseDueText("金曜まで", TODAY), "2026-12-04");
    assert.equal(parseDueText("来週の金曜まで", TODAY), "2026-12-04");
    assert.equal(parseDueText("来週月曜", TODAY), "2026-11-30");
    assert.equal(parseDueText("再来週の水曜", TODAY), "2026-12-09");
  });
  test("あいまいな言い方・無い日付・今日が無いときは日付を作らない", () => {
    assert.equal(parseDueText("来月に持ち越し", TODAY), undefined);
    assert.equal(parseDueText("次の会議まで", TODAY), undefined);
    assert.equal(parseDueText("2/30 まで", TODAY), undefined);
    assert.equal(parseDueText("12/10 まで"), undefined);
    assert.equal(parseDueText("2026-12-10"), "2026-12-10");
  });
});

describe("dueFromSourceLines：タイトルに近い根拠の行の「〜まで」", () => {
  test("箇条書きの議事録：テントの行の 12/10 を拾う（次回の会議の 12/9 は拾わない）", () => {
    assert.equal(dueFromSourceLines("もちつき大会のテントを自治会から 2 張り借りる", [MINUTES], TODAY), "2026-12-10");
  });
  test("Meet の文字起こし：発言の行の「12 月 10 日までに」を拾う", () => {
    assert.equal(dueFromSourceLines("自治会からテントを 2 張り借りる", [TRANSCRIPT], TODAY), "2026-12-10");
  });
  test("近い行が無ければ拾わない", () => {
    assert.equal(dueFromSourceLines("卒業式の記念品を決める", [MINUTES], TODAY), undefined);
  });
  test("近い行に「まで」の付いた日付が無ければ拾わない", () => {
    assert.equal(dueFromSourceLines("次回の運営委員会を図書室で開く", [MINUTES], TODAY), undefined);
  });
});

describe("sanitizeDraftItems：期限の欄が空のときの補い", () => {
  const ctx = { today: TODAY, members: MEMBERS };

  test("due_date が空なら due_text から", () => {
    const items = sanitizeDraftItems(
      [{ op: "add", kind: "task", title: "テントを借りる", due_text: "12 月 10 日まで", source_message_ids: ["m1"] }],
      refsFor("（本文なし）"),
      ctx,
    );
    assert.equal(items[0].due_date, "2026-12-10");
  });

  test("due_text も無ければ、タイトル・本文の「12/10 まで」から", () => {
    const items = sanitizeDraftItems(
      [{ op: "add", kind: "task", title: "テントを借りる", body: "会長が 12/10 までに頼む", source_message_ids: [] }],
      refsFor(""),
      ctx,
    );
    assert.equal(items[0].due_date, "2026-12-10");
  });

  test("どれも無ければ、根拠のメッセージのタイトルに近い行から（担当は本文に残る）", () => {
    const items = sanitizeDraftItems(
      [{ op: "add", kind: "task", title: "自治会からテントを 2 張り借りる", assignee: "佐藤", source_message_ids: ["m1"] }],
      refsFor(TRANSCRIPT),
      ctx,
    );
    assert.deepEqual(items, [
      {
        op: "add",
        kind: "task",
        title: "自治会からテントを 2 張り借りる",
        body: "担当：佐藤",
        due_date: "2026-12-10",
        source_message_ids: [MSG],
      },
    ]);
  });

  test("AI の due_date があればそれを使う（補いで上書きしない）", () => {
    const items = sanitizeDraftItems(
      [{ op: "add", kind: "task", title: "テントを借りる", due_date: "2026-12-08", due_text: "12/10 まで", source_message_ids: ["m1"] }],
      refsFor(MINUTES),
      ctx,
    );
    assert.equal(items[0].due_date, "2026-12-08");
  });

  test("補った日付も、今日とそれより前なら捨てる", () => {
    const items = sanitizeDraftItems(
      [{ op: "add", kind: "task", title: "資料を送る", due_text: "2026年11月20日まで", source_message_ids: [] }],
      refsFor(""),
      ctx,
    );
    assert.equal(items[0].due_date, undefined);
  });

  test("やること以外（決定・保留）には期限を付けない", () => {
    const items = sanitizeDraftItems(
      [
        { op: "add", kind: "decision", title: "テントは自治会から 2 張り借りる", due_text: "12/10 まで", source_message_ids: ["m1"] },
        { op: "add", kind: "pending", title: "テントの数", body: "12/10 までに決める", source_message_ids: ["m1"] },
      ],
      refsFor(MINUTES),
      ctx,
    );
    assert.equal(items[0].due_date, undefined);
    assert.equal(items[1].due_date, undefined);
    assert.equal(items[1].next_review_date, undefined);
  });

  test("根拠のメッセージを指していなければ、行からは拾わない", () => {
    const items = sanitizeDraftItems(
      [{ op: "add", kind: "task", title: "自治会からテントを 2 張り借りる", source_message_ids: [] }],
      refsFor(TRANSCRIPT),
      ctx,
    );
    assert.equal(items[0].due_date, undefined);
  });
});

describe("指示文と出力の形", () => {
  test("出力の形に due_text がある", () => {
    const candidate = MEETING_CANDIDATES_SCHEMA.properties?.candidates.items;
    assert.ok(candidate?.properties?.due_text);
  });
  test("指示文に、担当つきの「〜ことにした」は task、期限の言い方の例、文字起こしの形がある", () => {
    assert.match(MEETING_CANDIDATES_SYSTEM, /「〜ことにした」/);
    assert.match(MEETING_CANDIDATES_SYSTEM, /3 月 3 日までに/);
    assert.match(MEETING_CANDIDATES_SYSTEM, /文字起こし/);
  });
});
