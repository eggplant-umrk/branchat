// 結論（担当L）の単体テスト（npm run test:unit）
// components/items/conclusion.ts・AI の下書きの close の扱い（components/merge/draftRows.ts）・「前回から」の結論の出し方（lib/digest.ts）

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  conclusionErrorMessage,
  conclusionLabel,
  needsConclusion,
  shortenConclusion,
  validateConclusion,
} from "@/components/items/conclusion";
import { toInsertRows } from "@/components/merge/draftRows";
import { describeChanges } from "@/lib/digest";

const MR = "f1f1f1f1-0000-0000-0000-000000000001";
const DECISION = "b1b1b1b1-0000-0000-0000-000000000001";
const TASK = "b1b1b1b1-0000-0000-0000-000000000002";
const PENDING = "b1b1b1b1-0000-0000-0000-000000000003";

describe("結論が要るか", () => {
  test("決定・保留は必須、やることは任意", () => {
    assert.equal(needsConclusion("decision"), true);
    assert.equal(needsConclusion("pending"), true);
    assert.equal(needsConclusion("task"), false);
    assert.equal(needsConclusion(null), false);
  });

  test("見出しで必須か任意かがわかる", () => {
    assert.match(conclusionLabel("decision"), /必須/);
    assert.match(conclusionLabel("task"), /任意/);
  });
});

describe("結論の入力の確かめ", () => {
  test("決定・保留で空（空白だけ）ならエラー", () => {
    assert.notEqual(validateConclusion("decision", ""), null);
    assert.notEqual(validateConclusion("pending", "  \n "), null);
  });

  test("やることは空でもよい", () => {
    assert.equal(validateConclusion("task", ""), null);
  });

  test("中身があれば通る。2000 文字を超えるとエラー", () => {
    assert.equal(validateConclusion("decision", "月額 1000 円にする"), null);
    assert.notEqual(validateConclusion("task", "あ".repeat(2001)), null);
    assert.equal(validateConclusion("task", "あ".repeat(2000)), null);
  });
});

describe("一覧に出す短い結論", () => {
  test("改行は空白にし、長ければ … で切る", () => {
    assert.equal(shortenConclusion("月額\n1000 円"), "月額 1000 円");
    assert.equal(shortenConclusion("あ".repeat(70), 60), `${"あ".repeat(60)}…`);
  });
});

describe("DB のエラーコードを日本語に", () => {
  test("結論のコードは日本語になり、ほかは null", () => {
    assert.match(conclusionErrorMessage("conclusion_required") ?? "", /結論/);
    assert.match(conclusionErrorMessage("conclusion_needs_done") ?? "", /完了/);
    assert.match(conclusionErrorMessage("conclusion_too_long") ?? "", /2000/);
    assert.equal(conclusionErrorMessage("not_found"), null);
  });
});

describe("AI の下書きの完了（close）", () => {
  const targets = [
    { id: DECISION, kind: "decision" as const },
    { id: TASK, kind: "task" as const },
    { id: PENDING, kind: "pending" as const },
  ];

  test("本文は結論として入り、決定・保留で本文が無いものは外す。やることは本文が無くても入る", () => {
    const { rows, skipped } = toInsertRows(
      [
        { op: "close", target_main_item_id: DECISION, source_message_ids: [] },
        { op: "close", target_main_item_id: PENDING, body: "  青にする ", source_message_ids: [] },
        { op: "close", target_main_item_id: TASK, source_message_ids: [] },
      ],
      MR,
      targets,
      new Set(),
    );
    assert.equal(skipped, 1);
    assert.deepEqual(
      rows.map((r) => [r.target_main_item_id, r.conclusion, r.body]),
      [
        [PENDING, "青にする", null],
        [TASK, null, null],
      ],
    );
  });

  test("変更（update）の行には結論を入れない", () => {
    const { rows } = toInsertRows(
      [{ op: "update", target_main_item_id: DECISION, title: "新しい名前", body: "本文", source_message_ids: [] }],
      MR,
      targets,
      new Set(),
    );
    assert.equal(rows[0].conclusion, null);
    assert.equal(rows[0].body, "本文");
  });

  test("対象の種類がわからないときは外さず、DB の確かめに任せる", () => {
    const { rows, skipped } = toInsertRows(
      [{ op: "close", target_main_item_id: DECISION, source_message_ids: [] }],
      MR,
      [{ id: DECISION }],
      new Set(),
    );
    assert.equal(skipped, 0);
    assert.equal(rows.length, 1);
  });
});

describe("「前回から」の変わった所に結論を出す", () => {
  const names = new Map<string, string>();

  test("完了にして結論が入ると、状態と結論が出る", () => {
    assert.deepEqual(
      describeChanges(
        { status: "open", conclusion: null },
        { status: "done", conclusion: "月額 1000 円にする" },
        names,
      ),
      ["状態 未完了 → 完了", "結論「月額 1000 円にする」"],
    );
  });

  test("未完了に戻して結論が空になると「結論を空にした」", () => {
    assert.deepEqual(
      describeChanges({ status: "done", conclusion: "前の結論" }, { status: "open", conclusion: null }, names),
      ["状態 完了 → 未完了", "結論を空にした"],
    );
  });

  test("長い結論は 40 文字で切る", () => {
    const [, detail] = describeChanges(
      { status: "open", conclusion: null },
      { status: "done", conclusion: "あ".repeat(50) },
      names,
    );
    assert.equal(detail, `結論「${"あ".repeat(40)}…」`);
  });
});
