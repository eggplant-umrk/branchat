// DraftItem の検査（AI の出力を信じない）と、JsonSchema の検査・変換の単体テスト。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  MAX_DRAFT_ITEMS,
  MEETING_CANDIDATES_SYSTEM,
  MERGE_DRAFT_SYSTEM,
  MERGE_DRAFT_SCHEMA,
  buildMergeDraftPrompt,
  buildRefTable,
  sanitizeDraftItems,
  sanitizeTopics,
  type PromptMainItem,
  type PromptMessage,
} from "@/lib/ai/draft";
import { validateJson } from "@/lib/ai/schema";

const MSG1 = "11111111-1111-4111-8111-111111111111";
const MSG2 = "22222222-2222-4222-8222-222222222222";
const ITEM1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_PROJECT_ITEM = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const UNKNOWN_MSG = "33333333-3333-4333-8333-333333333333";

const messages: PromptMessage[] = [
  { id: MSG1, body: "金曜までに見積もりを出します", author: "田中" },
  { id: MSG2, body: "了解、それで決定で", author: "佐藤" },
];
const mainItems: PromptMainItem[] = [{ id: ITEM1, kind: "task", title: "見積もりを作る", body: "" }];
const refs = buildRefTable(messages, mainItems);

describe("sanitizeDraftItems：id の検査", () => {
  test("短い参照（m1・i1）を本物の id に戻す", () => {
    const items = sanitizeDraftItems(
      [{ op: "update", target_main_item_id: "i1", title: "見積もりを金曜までに出す", source_message_ids: ["m1", "m2"] }],
      refs,
    );
    assert.deepEqual(items, [
      { op: "update", target_main_item_id: ITEM1, title: "見積もりを金曜までに出す", source_message_ids: [MSG1, MSG2] },
    ]);
  });

  test("本物の id をそのまま書いてきても通す", () => {
    const items = sanitizeDraftItems([{ op: "close", target_main_item_id: ITEM1, source_message_ids: [MSG2] }], refs);
    assert.deepEqual(items, [{ op: "close", target_main_item_id: ITEM1, source_message_ids: [MSG2] }]);
  });

  test("読んでいない main 項目（よそのプロジェクトの id・存在しない参照）を指す update / close は落とす", () => {
    const items = sanitizeDraftItems(
      [
        { op: "update", target_main_item_id: OTHER_PROJECT_ITEM, title: "x", source_message_ids: [] },
        { op: "close", target_main_item_id: "i99", source_message_ids: [] },
        { op: "close", source_message_ids: [] },
        { op: "update", target_main_item_id: 123, title: "x", source_message_ids: [] },
      ],
      refs,
    );
    assert.deepEqual(items, []);
  });

  test("読んでいないメッセージの id は source_message_ids から落とす（重複も除く）", () => {
    const items = sanitizeDraftItems(
      [{ op: "add", kind: "decision", title: "見積もりは金曜", source_message_ids: ["m2", UNKNOWN_MSG, "m9", 5, MSG2, "m1"] }],
      refs,
    );
    assert.deepEqual(items[0].source_message_ids, [MSG2, MSG1]);
  });

  test("add の target_main_item_id は捨てる", () => {
    const items = sanitizeDraftItems(
      [{ op: "add", kind: "task", title: "t", target_main_item_id: "i1", source_message_ids: [] }],
      refs,
    );
    assert.deepEqual(items, [{ op: "add", kind: "task", title: "t", source_message_ids: [] }]);
  });
});

describe("sanitizeDraftItems：形の検査", () => {
  test("op・kind が変な項目、title の無い add、中身の無い update は落とす", () => {
    const items = sanitizeDraftItems(
      [
        null,
        "文字列",
        [],
        { op: "delete", target_main_item_id: "i1", source_message_ids: [] },
        { op: "add", kind: "idea", title: "x", source_message_ids: [] },
        { op: "add", kind: "task", title: "   ", source_message_ids: [] },
        { op: "add", kind: "task", source_message_ids: [] },
        { op: "update", target_main_item_id: "i1", source_message_ids: [] },
        { op: "add", kind: "pending", title: "  残す  ", body: "  ", source_message_ids: "m1" },
      ],
      refs,
    );
    assert.deepEqual(items, [{ op: "add", kind: "pending", title: "残す", source_message_ids: [] }]);
  });

  test("配列でなければ空", () => {
    assert.deepEqual(sanitizeDraftItems({ items: [] }, refs), []);
    assert.deepEqual(sanitizeDraftItems(undefined, refs), []);
  });

  test("長すぎる title は切り詰め、件数は上限まで", () => {
    const many = Array.from({ length: MAX_DRAFT_ITEMS + 10 }, () => ({
      op: "add",
      kind: "task",
      title: "あ".repeat(500),
      source_message_ids: [],
    }));
    const items = sanitizeDraftItems(many, refs);
    assert.equal(items.length, MAX_DRAFT_ITEMS);
    assert.equal(items[0].title?.length, 200);
  });
});

describe("sanitizeDraftItems：中身の変わらない「変える」", () => {
  const itemsWithBody: PromptMainItem[] = [
    { id: ITEM1, kind: "task", title: "見積もりを作る", body: "金曜まで" },
  ];
  const refsWithBody = buildRefTable(messages, itemsWithBody);

  test("種類・題名・本文がすべて今と同じ update は落とす", () => {
    const items = sanitizeDraftItems(
      [
        { op: "update", target_main_item_id: "i1", kind: "task", title: "見積もりを作る", body: "金曜まで", source_message_ids: ["m1"] },
        { op: "update", target_main_item_id: "i1", title: "  見積もりを作る  ", source_message_ids: [] },
      ],
      refsWithBody,
    );
    assert.deepEqual(items, []);
  });

  test("今と同じ欄は外し、変わる欄だけを残す", () => {
    const items = sanitizeDraftItems(
      [{ op: "update", target_main_item_id: "i1", kind: "task", title: "見積もりを作る", body: "月曜まで", source_message_ids: ["m2"] }],
      refsWithBody,
    );
    assert.deepEqual(items, [{ op: "update", target_main_item_id: ITEM1, body: "月曜まで", source_message_ids: [MSG2] }]);
  });

  test("種類だけ変わる update は残す", () => {
    const items = sanitizeDraftItems(
      [{ op: "update", target_main_item_id: "i1", kind: "decision", title: "見積もりを作る", source_message_ids: [] }],
      refsWithBody,
    );
    assert.deepEqual(items, [{ op: "update", target_main_item_id: ITEM1, kind: "decision", source_message_ids: [] }]);
  });

  test("close は今と同じでも落とさない", () => {
    const items = sanitizeDraftItems(
      [{ op: "close", target_main_item_id: "i1", body: "金曜まで", source_message_ids: [] }],
      refsWithBody,
    );
    assert.equal(items.length, 1);
  });
});

describe("sanitizeTopics", () => {
  test("文字列だけ・空と重複を除く", () => {
    assert.deepEqual(sanitizeTopics(["予算", " 予算 ", "", 3, null, "日程"]), ["予算", "日程"]);
    assert.deepEqual(sanitizeTopics("予算"), []);
  });
});

describe("プロンプト", () => {
  test("メッセージと main 項目は短い参照で並ぶ（長い id は入れない）", () => {
    const prompt = buildMergeDraftPrompt("見積もりの相談", mainItems, messages);
    assert.ok(prompt.includes("[i1] (やること) 見積もりを作る"));
    assert.ok(prompt.includes("[m1] 田中: 金曜までに見積もりを出します"));
    assert.ok(prompt.includes("[m2] 佐藤: 了解、それで決定で"));
    assert.ok(!prompt.includes(MSG1));
    assert.ok(!prompt.includes(ITEM1));
  });
});

describe("validateJson", () => {
  test("MERGE_DRAFT_SCHEMA に合う・合わない", () => {
    assert.equal(validateJson(MERGE_DRAFT_SCHEMA, { items: [] }), null);
    assert.equal(
      validateJson(MERGE_DRAFT_SCHEMA, { items: [{ op: "add", kind: "task", title: "t", source_message_ids: ["m1"] }] }),
      null,
    );
    assert.notEqual(validateJson(MERGE_DRAFT_SCHEMA, {}), null);
    assert.notEqual(validateJson(MERGE_DRAFT_SCHEMA, { items: [{ op: "add" }] }), null);
    assert.notEqual(validateJson(MERGE_DRAFT_SCHEMA, { items: [{ op: "move", source_message_ids: [] }] }), null);
    assert.notEqual(validateJson(MERGE_DRAFT_SCHEMA, { items: [{ op: "add", source_message_ids: [1] }] }), null);
    assert.notEqual(validateJson(MERGE_DRAFT_SCHEMA, null), null);
  });

  test("integer・number・boolean・nullable", () => {
    assert.equal(validateJson({ type: "integer" }, 3), null);
    assert.notEqual(validateJson({ type: "integer" }, 3.5), null);
    assert.equal(validateJson({ type: "number" }, 3.5), null);
    assert.notEqual(validateJson({ type: "number" }, "3"), null);
    assert.equal(validateJson({ type: "boolean" }, false), null);
    assert.equal(validateJson({ type: "string", nullable: true }, null), null);
    assert.notEqual(validateJson({ type: "string" }, null), null);
  });
});

describe("AI への指示文", () => {
  test("決まったことを漏らさないよう「一つ残らず項目にする」と書いてある（話し合いと議事録の両方）", () => {
    for (const system of [MERGE_DRAFT_SYSTEM, MEETING_CANDIDATES_SYSTEM]) {
      assert.ok(system.includes("決まったことは一つ残らず項目にする"));
      assert.ok(system.includes("task=やること"));
      assert.ok(!system.includes("タスク"));
    }
  });
});

describe("担当・期限・見直す日を欄に入れる（受け入れ第3回）", () => {
  const USER_TANAKA = "44444444-4444-4444-8444-444444444444";
  const withMembers = buildRefTable(messages, mainItems, [{ id: USER_TANAKA, name: "田中" }]);

  test("やることの期限・担当、保留の見直す日を、偽の AI の出力から欄に入れる", () => {
    const items = sanitizeDraftItems(
      [
        { op: "add", kind: "task", title: "引き継ぎ資料を送る", due_date: "2026-12-04", assignee: "田中さん", source_message_ids: ["m1"] },
        { op: "add", kind: "pending", title: "料金表の改定", next_review_date: "2026-12-10", source_message_ids: [] },
      ],
      withMembers,
    );
    assert.deepEqual(items, [
      { op: "add", kind: "task", title: "引き継ぎ資料を送る", due_date: "2026-12-04", assignee_id: USER_TANAKA, source_message_ids: [MSG1] },
      { op: "add", kind: "pending", title: "料金表の改定", next_review_date: "2026-12-10", source_message_ids: [] },
    ]);
  });

  test("種類に合わない日付・正しくない日付・一覧にいない担当は入れない（項目は残す）", () => {
    const items = sanitizeDraftItems(
      [
        { op: "add", kind: "decision", title: "会場は公民館", due_date: "2026-12-04", next_review_date: "2026-12-05", source_message_ids: [] },
        { op: "add", kind: "task", title: "見積もり", due_date: "2026-02-30", assignee: "u1", source_message_ids: [] },
        { op: "add", kind: "pending", title: "日付の形が違う", next_review_date: "12/10", source_message_ids: [] },
      ],
      withMembers,
    );
    assert.deepEqual(items, [
      { op: "add", kind: "decision", title: "会場は公民館", source_message_ids: [] },
      { op: "add", kind: "task", title: "見積もり", body: "担当：u1", source_message_ids: [] },
      { op: "add", kind: "pending", title: "日付の形が違う", source_message_ids: [] },
    ]);
  });

  test("メンバーを渡していなければ担当は欄に入れず、本文に残す", () => {
    const items = sanitizeDraftItems(
      [{ op: "add", kind: "task", title: "見積もり", assignee: "田中", source_message_ids: [] }],
      refs,
    );
    assert.equal(items[0].assignee_id, undefined);
    assert.equal(items[0].body, "担当：田中");
  });

  test("「変える」で期限だけが変わるときも落とさない", () => {
    const items = sanitizeDraftItems(
      [{ op: "update", target_main_item_id: "i1", due_date: "2026-12-11", source_message_ids: [] }],
      withMembers,
    );
    assert.deepEqual(items, [{ op: "update", target_main_item_id: ITEM1, due_date: "2026-12-11", source_message_ids: [] }]);
  });

  test("プロンプトに今日の日付とメンバーの一覧が入り、指示文に欄の決まりがある", () => {
    const prompt = buildMergeDraftPrompt("相談", mainItems, messages, {
      today: "2026-11-28",
      members: [{ id: USER_TANAKA, name: "田中" }],
    });
    assert.ok(prompt.includes("## 今日\n2026-11-28"));
    assert.ok(prompt.includes("- 田中"));
    assert.ok(!prompt.includes(USER_TANAKA), "長い id は渡さない");
    for (const system of [MERGE_DRAFT_SYSTEM, MEETING_CANDIDATES_SYSTEM]) {
      assert.ok(system.includes("due_date"));
      assert.ok(system.includes("next_review_date"));
      assert.ok(system.includes("assignee"));
    }
  });

  test("出力の形に due_date・next_review_date・assignee がある", () => {
    const item = MERGE_DRAFT_SCHEMA.properties?.items?.items?.properties ?? {};
    assert.ok("due_date" in item && "next_review_date" in item && "assignee" in item);
  });
});

describe("担当の名前は受け取る側で確かめる・日付は今日より後だけ（受け入れ第4回）", () => {
  const ME = "55555555-5555-4555-8555-555555555555";
  const SATO = "66666666-6666-4666-8666-666666666666";
  // メンバーは「あなた（デモ）」だけ（デモの見本の田中さんはメンバーではない）
  const onlyMe = buildRefTable(messages, mainItems, [{ id: ME, name: "あなた（デモ）" }]);
  const two = buildRefTable(messages, mainItems, [
    { id: ME, name: "あなた（デモ）" },
    { id: SATO, name: "佐藤 花子" },
  ]);

  test("合う：メンバーの表示名とはっきり合えば担当の欄に入れる（空白・さんは比べない）", () => {
    const items = sanitizeDraftItems(
      [{ op: "add", kind: "task", title: "会場を押さえる", assignee: "佐藤花子さん", source_message_ids: [] }],
      two,
    );
    assert.deepEqual(items, [{ op: "add", kind: "task", title: "会場を押さえる", assignee_id: SATO, source_message_ids: [] }]);
  });

  test("合わない：唯一のメンバーでも担当にせず、本文の末尾に「担当：田中」を必ず残す", () => {
    const items = sanitizeDraftItems(
      [
        { op: "add", kind: "task", title: "見積もりを出す", assignee: "田中さん", source_message_ids: [] },
        { op: "add", kind: "task", title: "資料を直す", body: "先方の指摘ぶん", assignee: "セッション B", source_message_ids: [] },
        // 部分一致（「佐藤」と「佐藤 花子」）も、あいまいなので入れない
        { op: "add", kind: "task", title: "下見", assignee: "佐藤", source_message_ids: [] },
      ],
      two,
    );
    assert.deepEqual(items, [
      { op: "add", kind: "task", title: "見積もりを出す", body: "担当：田中", source_message_ids: [] },
      { op: "add", kind: "task", title: "資料を直す", body: "先方の指摘ぶん\n担当：セッションB", source_message_ids: [] },
      { op: "add", kind: "task", title: "下見", body: "担当：佐藤", source_message_ids: [] },
    ]);
    const solo = sanitizeDraftItems(
      [{ op: "add", kind: "task", title: "見積もりを出す", assignee: "田中", source_message_ids: [] }],
      onlyMe,
    );
    assert.equal(solo[0].assignee_id, undefined);
    assert.equal(solo[0].body, "担当：田中");
  });

  test("本文にすでにある：名前が本文にあれば二重に書かない（変えるのときも）", () => {
    const items = sanitizeDraftItems(
      [{ op: "add", kind: "task", title: "見積もりを出す", body: "担当：田中さん（金曜まで）", assignee: "田中", source_message_ids: [] }],
      onlyMe,
    );
    assert.deepEqual(items, [
      { op: "add", kind: "task", title: "見積もりを出す", body: "担当：田中さん（金曜まで）", source_message_ids: [] },
    ]);
    const withBody = buildRefTable(messages, [{ ...mainItems[0], body: "田中さんが作る" }], [{ id: ME, name: "あなた（デモ）" }]);
    // 本文にもう名前があり、ほかに変わる欄が無い「変える」は落とす
    assert.deepEqual(
      sanitizeDraftItems([{ op: "update", target_main_item_id: "i1", assignee: "田中", source_message_ids: [] }], withBody),
      [],
    );
    // 本文に名前が無ければ、今の本文の末尾に足す
    assert.deepEqual(
      sanitizeDraftItems([{ op: "update", target_main_item_id: "i1", assignee: "鈴木", source_message_ids: [] }], withBody),
      [{ op: "update", target_main_item_id: ITEM1, body: "田中さんが作る\n担当：鈴木", source_message_ids: [] }],
    );
  });

  test("今日とそれより前の期限・見直す日は捨てる（今日を渡したとき）", () => {
    const items = sanitizeDraftItems(
      [
        { op: "add", kind: "task", title: "前の日", due_date: "2026-11-27", source_message_ids: [] },
        { op: "add", kind: "task", title: "今日", due_date: "2026-11-28", source_message_ids: [] },
        { op: "add", kind: "task", title: "あした", due_date: "2026-11-29", source_message_ids: [] },
        { op: "add", kind: "pending", title: "今日を見直す日に", next_review_date: "2026-11-28", source_message_ids: [] },
        { op: "add", kind: "pending", title: "来週", next_review_date: "2026-12-04", source_message_ids: [] },
      ],
      refs,
      { today: "2026-11-28" },
    );
    assert.deepEqual(
      items.map((i) => [i.title, i.due_date ?? i.next_review_date ?? null]),
      [["前の日", null], ["今日", null], ["あした", "2026-11-29"], ["今日を見直す日に", null], ["来週", "2026-12-04"]],
    );
  });

  test("指示文：名前が一致しないメンバーを担当にしない・担当の名前は必ず返す・あいまいな日は入れない・言い換えで崩さない", () => {
    for (const system of [MERGE_DRAFT_SYSTEM, MEETING_CANDIDATES_SYSTEM]) {
      assert.ok(system.includes("名前が一致しないメンバーを担当にしない"));
      assert.ok(system.includes("必ず入れる"));
      assert.ok(system.includes("来月に持ち越し"));
      assert.ok(system.includes("言い換えで日本語を崩さない"));
    }
  });
});
