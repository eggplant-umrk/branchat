// 議事録の候補をマージ依頼の下書きの項目にする（components/meeting/meetingToDraft.ts）

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { DraftItem } from "@/lib/ai/contracts";
import {
  candidatesToRows,
  describeAddResult,
  isClosedBranchState,
  parseAddCandidatesResult,
  pickDraftTarget,
} from "@/components/meeting/meetingToDraft";

const MR = "f1f1f1f1-0000-0000-0000-000000000001";
const TARGET = "b1b1b1b1-0000-0000-0000-000000000001";
const OTHER_PROJECT_ITEM = "b1b1b1b1-0000-0000-0000-000000000099";
const MSG = "c1c1c1c1-0000-0000-0000-000000000001";
const OTHER_BRANCH_MSG = "c1c1c1c1-0000-0000-0000-000000000099";

const addCandidate = (title: string, extra: Partial<DraftItem> = {}): DraftItem => ({
  op: "add",
  kind: "decision",
  title,
  body: "本文",
  source_message_ids: [],
  ...extra,
});

describe("候補を入れる先のマージ依頼を決める", () => {
  test("進行中が無ければ作る", () => {
    assert.deepEqual(pickDraftTarget([]), { kind: "none" });
    assert.deepEqual(
      pickDraftTarget([
        { id: "a", status: "merged" },
        { id: "b", status: "rejected" },
      ]),
      { kind: "none" },
    );
  });

  test("下書きがあればそこに入れる", () => {
    assert.deepEqual(
      pickDraftTarget([
        { id: "a", status: "merged" },
        { id: "b", status: "draft" },
      ]),
      { kind: "draft", id: "b" },
    );
  });

  test("レビュー待ちがあれば入れられない", () => {
    assert.deepEqual(pickDraftTarget([{ id: "c", status: "open" }]), { kind: "open", id: "c" });
  });
});

describe("マージ済み・クローズのブランチでは候補を入れない", () => {
  test("merged・closed は止める。discussing・merge_pending・stale は止めない", () => {
    assert.equal(isClosedBranchState("merged"), true);
    assert.equal(isClosedBranchState("closed"), true);
    assert.equal(isClosedBranchState("discussing"), false);
    assert.equal(isClosedBranchState("merge_pending"), false);
    assert.equal(isClosedBranchState("stale"), false);
  });
});

describe("候補を項目にする", () => {
  test("追加の候補は種類・タイトル・本文・根拠をそのまま項目にする", () => {
    const result = candidatesToRows(
      [addCandidate("月額 1000 円にする", { source_message_ids: [MSG] })],
      MR,
      [],
      new Set([MSG]),
      [],
    );
    assert.equal(result.skipped, 0);
    assert.equal(result.duplicates, 0);
    assert.deepEqual(result.rows, [
      {
        merge_request_id: MR,
        op: "add",
        kind: "decision",
        title: "月額 1000 円にする",
        body: "本文",
        source_message_ids: [MSG],
      },
    ]);
  });

  test("根拠のメッセージは、このブランチのものだけ残す", () => {
    const result = candidatesToRows(
      [addCandidate("A", { source_message_ids: [MSG, OTHER_BRANCH_MSG] })],
      MR,
      [],
      new Set([MSG]),
      [],
    );
    assert.deepEqual(result.rows[0].source_message_ids, [MSG]);
  });

  test("完了の候補は対象の項目だけを持つ", () => {
    const result = candidatesToRows(
      [{ op: "close", target_main_item_id: TARGET, title: "無視される", source_message_ids: [] }],
      MR,
      [{ id: TARGET }],
      new Set(),
      [],
    );
    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0].op, "close");
    assert.equal(result.rows[0].target_main_item_id, TARGET);
    assert.equal(result.rows[0].title, null);
  });

  test("形が合わない候補（種類・タイトルなし、別プロジェクトの対象）は外す", () => {
    const result = candidatesToRows(
      [
        addCandidate("", {}),
        { op: "add", title: "種類なし", source_message_ids: [] },
        { op: "update", target_main_item_id: OTHER_PROJECT_ITEM, title: "X", source_message_ids: [] },
        addCandidate("残る"),
      ],
      MR,
      [{ id: TARGET }],
      new Set(),
      [],
    );
    assert.deepEqual(
      result.rows.map((r) => r.title),
      ["残る"],
    );
    assert.equal(result.skipped, 3);
  });
});

describe("同じ内容は二重に入れない", () => {
  test("すでに入っている項目と同じ op・対象・タイトルは入れない", () => {
    const result = candidatesToRows(
      [addCandidate("月額 1000 円にする"), addCandidate("無料枠は 5 つ")],
      MR,
      [],
      new Set(),
      [{ op: "add", target_main_item_id: null, title: " 月額  1000 円にする " }],
    );
    assert.deepEqual(
      result.rows.map((r) => r.title),
      ["無料枠は 5 つ"],
    );
    assert.equal(result.duplicates, 1);
  });

  test("同じ候補を 2 回入れても、2 回目は何も入らない", () => {
    const candidates = [addCandidate("A"), { op: "close", target_main_item_id: TARGET, source_message_ids: [] } as DraftItem];
    const first = candidatesToRows(candidates, MR, [{ id: TARGET }], new Set(), []);
    assert.equal(first.rows.length, 2);
    const existing = first.rows.map((r) => ({
      op: r.op,
      target_main_item_id: r.target_main_item_id ?? null,
      title: r.title ?? null,
    }));
    const second = candidatesToRows(candidates, MR, [{ id: TARGET }], new Set(), existing);
    assert.equal(second.rows.length, 0);
    assert.equal(second.duplicates, 2);
  });

  test("選んだ候補どうしで重なったものも 1 つにする", () => {
    const result = candidatesToRows([addCandidate("A"), addCandidate("A ")], MR, [], new Set(), []);
    assert.equal(result.rows.length, 1);
    assert.equal(result.duplicates, 1);
  });

  test("タイトルが同じでも op が違えば別の項目として入れる", () => {
    const result = candidatesToRows(
      [{ op: "update", target_main_item_id: TARGET, title: "A", source_message_ids: [] }],
      MR,
      [{ id: TARGET }],
      new Set(),
      [{ op: "add", target_main_item_id: null, title: "A" }],
    );
    assert.equal(result.rows.length, 1);
  });
});

describe("RPC add_candidates_to_draft の戻り値を読む", () => {
  test("下書きに入れた結果", () => {
    assert.deepEqual(
      parseAddCandidatesResult({ merge_request_id: MR, status: "draft", added: 2, skipped: 1, duplicates: 3 }),
      { mergeRequestId: MR, status: "draft", added: 2, skipped: 1, duplicates: 3, replaced: 0 },
    );
  });

  test("レビュー待ちがあったとき・入れる先を作らなかったとき", () => {
    assert.deepEqual(
      parseAddCandidatesResult({ merge_request_id: MR, status: "open", added: 0, skipped: 0, duplicates: 0 }),
      { mergeRequestId: MR, status: "open", added: 0, skipped: 0, duplicates: 0, replaced: 0 },
    );
    assert.deepEqual(
      parseAddCandidatesResult({ merge_request_id: null, status: null, added: 0, skipped: 2, duplicates: 0 }),
      { mergeRequestId: null, status: null, added: 0, skipped: 2, duplicates: 0, replaced: 0 },
    );
  });

  test("作り直した（redo_ai_draft）ときは、消した AI の項目の数も読む", () => {
    assert.deepEqual(
      parseAddCandidatesResult({ merge_request_id: MR, status: "draft", added: 3, skipped: 0, duplicates: 1, replaced: 4 }),
      { mergeRequestId: MR, status: "draft", added: 3, skipped: 0, duplicates: 1, replaced: 4 },
    );
  });

  test("形が違えば null", () => {
    assert.equal(parseAddCandidatesResult(null), null);
    assert.equal(parseAddCandidatesResult([]), null);
    assert.equal(parseAddCandidatesResult({ merge_request_id: MR, status: "merged", added: 0, skipped: 0, duplicates: 0 }), null);
    assert.equal(parseAddCandidatesResult({ merge_request_id: MR, status: "draft", added: "1", skipped: 0, duplicates: 0 }), null);
    assert.equal(parseAddCandidatesResult({ merge_request_id: null, status: "draft", added: 1, skipped: 0, duplicates: 0 }), null);
  });
});

describe("結果の文", () => {
  test("入れた件数と、外した理由を出す", () => {
    assert.equal(describeAddResult(2, 0, 0), "候補から 2 件を反映のお願いの下書きに入れました。");
    assert.equal(
      describeAddResult(1, 1, 2),
      "候補から 1 件を反映のお願いの下書きに入れました（1 件は形が合わないため外しました。2 件はすでに入っている項目と同じ内容なので入れませんでした）。",
    );
    assert.equal(
      describeAddResult(0, 0, 3),
      "新しく入れる項目はありませんでした（3 件はすでに入っている項目と同じ内容なので入れませんでした）。",
    );
  });
});
