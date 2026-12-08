// 発言から「決まったことにする」（担当G）の単体テスト（npm run test:unit）
// components/branch/decideFromMessage.ts：題名の作り方とエラーの日本語化

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  ALREADY_DECIDED_MESSAGE,
  DECIDE_TITLE_LENGTH,
  draftFromMessage,
  toDecideError,
} from "@/components/branch/decideFromMessage";

describe("draftFromMessage：題名と中身の初めの値", () => {
  test("1 行の短い発言は、そのまま題名にして中身は空", () => {
    assert.deepEqual(draftFromMessage("  月額 1000 円にしましょう  "), { title: "月額 1000 円にしましょう", body: "" });
  });

  test("長い発言は先頭を題名に、全文を中身に", () => {
    const long = "あ".repeat(DECIDE_TITLE_LENGTH + 10);
    const result = draftFromMessage(long);
    assert.equal(result.title, `${"あ".repeat(DECIDE_TITLE_LENGTH)}…`);
    assert.equal(result.body, long);
  });

  test("複数行の発言は最初の行を題名に、全文を中身に", () => {
    const text = "\n料金は 1000 円で決定\r\n理由：競合より安い\n";
    assert.deepEqual(draftFromMessage(text), { title: "料金は 1000 円で決定", body: "料金は 1000 円で決定\n理由：競合より安い" });
  });

  test("ちょうど上限の長さなら、まだ 1 行のまま題名だけ", () => {
    const text = "い".repeat(DECIDE_TITLE_LENGTH);
    assert.deepEqual(draftFromMessage(text), { title: text, body: "" });
  });

  test("絵文字などのサロゲートペアの途中で切らない", () => {
    const text = "😀".repeat(DECIDE_TITLE_LENGTH + 1);
    assert.equal(Array.from(draftFromMessage(text).title).length, DECIDE_TITLE_LENGTH + 1); // 60 文字 + …
  });
});

describe("draftFromMessage：話し手の札と最初の 1 文（担当U）", () => {
  test("先頭の話し手の札を外し、最初の 1 文を題名に、全文を中身に", () => {
    const text = "【営業 田中】では、年額と月額の両方を見積書に載せて出します。来週の月曜に送ります。";
    assert.deepEqual(draftFromMessage(text), {
      title: "では、年額と月額の両方を見積書に載せて出します",
      body: text,
    });
  });

  test("札だけ外して 1 文なら、題名はその文、中身は札つきの全文", () => {
    const text = "【経理 山本】年額で前払いなら 10% 引きにできます。";
    assert.deepEqual(draftFromMessage(text), { title: "年額で前払いなら 10% 引きにできます", body: text });
  });

  test("最初の文が問いかけなら、次の文を題名に", () => {
    const text = "【営業 田中】B 社の事例でお願いします。効果の数字が入った版はありますか？";
    assert.equal(draftFromMessage(text).title, "B 社の事例でお願いします");
    const question = "どちらにしますか？年額で出しましょう。";
    assert.deepEqual(draftFromMessage(question), { title: "年額で出しましょう", body: question });
  });

  test("問いかけしか無いときは、その問いかけを題名に", () => {
    assert.deepEqual(draftFromMessage("年額にしますか？"), { title: "年額にしますか？", body: "" });
  });

  test("半角の ? でも区切る", () => {
    assert.equal(draftFromMessage("年額? 月額にします").title, "月額にします");
  });

  test("議事録の見出しは話し手の札として外さない", () => {
    assert.equal(draftFromMessage("【議事録】11/27 打ち合わせ\n年額で決定").title, "【議事録】11/27 打ち合わせ");
  });

  test("1 文が長すぎるときは先頭を題名にして「…」", () => {
    const long = `【営業 田中】${"う".repeat(DECIDE_TITLE_LENGTH + 5)}。`;
    const result = draftFromMessage(long);
    assert.equal(result.title, `${"う".repeat(DECIDE_TITLE_LENGTH)}…`);
    assert.equal(result.body, long);
  });
});

describe("toDecideError：エラーの日本語化", () => {
  test("同じ発言の 2 回目", () => {
    assert.equal(toDecideError({ message: "already_decided", code: "23505" }), ALREADY_DECIDED_MESSAGE);
    assert.equal(ALREADY_DECIDED_MESSAGE, "この発言はもう決まったことに載っています");
  });

  test("ほかのコードも日本語になり、英語のコードは出さない", () => {
    for (const code of [
      "not_owner",
      "title_required",
      "title_too_long",
      "target_not_open",
      "target_missing",
      "target_not_in_project",
      "not_found",
    ]) {
      const text = toDecideError({ message: code });
      assert.ok(!text.includes(code), `${code} がそのまま出ている`);
      assert.match(text, /[ぁ-ん]/);
    }
  });
});
