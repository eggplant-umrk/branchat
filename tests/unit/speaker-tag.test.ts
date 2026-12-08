// 発言の先頭の話し手の札（担当U）の単体テスト（npm run test:unit）
// components/branch/speakerTag.ts

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { speakerFromBody, stripSpeakerTag } from "@/components/branch/speakerTag";

describe("speakerFromBody：話し手の札", () => {
  test("「【営業 田中】」は話し手「田中」、本文から札を外す", () => {
    assert.deepEqual(speakerFromBody("【営業 田中】A 社から聞かれました。"), {
      speaker: "田中",
      text: "A 社から聞かれました。",
    });
  });

  test("全角の空白でも区切る・名前だけの札もよい", () => {
    assert.equal(speakerFromBody("【企画　鈴木】用意します。")?.speaker, "鈴木");
    assert.equal(speakerFromBody("【田中】はい")?.speaker, "田中");
  });

  test("最後のことばが英数字で始まる札（「セッション A（ログイン担当）」）は、札の全体を話し手にする", () => {
    assert.equal(speakerFromBody("【セッション A（ログイン担当）】はい")?.speaker, "セッション A（ログイン担当）");
    assert.equal(speakerFromBody("【セッション B】はい")?.speaker, "セッション B");
    assert.equal(speakerFromBody("【1 年 学級委員 中村】はい")?.speaker, "中村");
  });

  test("括弧の中に空白がある札（「セッション C（DB 担当）」）も、途中で切らずに札の全体を話し手にする", () => {
    assert.deepEqual(speakerFromBody("【セッション C（DB 担当）】はい、複数形で作りました。"), {
      speaker: "セッション C（DB 担当）",
      text: "はい、複数形で作りました。",
    });
    assert.equal(speakerFromBody("【セッション B（一覧画面担当）】はい")?.speaker, "セッション B（一覧画面担当）");
    assert.equal(speakerFromBody("【Session C (DB team)】ok")?.speaker, "Session C (DB team)");
    // 名前のあとの括弧（役職など）は名前と 1 つのことば
    assert.equal(speakerFromBody("【営業 田中（課長 代理）】はい")?.speaker, "田中（課長 代理）");
  });

  test("札の後ろの空白も外す", () => {
    assert.equal(speakerFromBody("【経理 山本】 年額です")?.text, "年額です");
  });

  test("札が無い・途中にある・議事録の見出しは null", () => {
    assert.equal(speakerFromBody("ふつうの発言"), null);
    assert.equal(speakerFromBody("あとで【営業 田中】に聞く"), null);
    assert.equal(speakerFromBody("【議事録】11/27 打ち合わせ"), null);
    assert.equal(speakerFromBody("【議事録 2/3】\n続き"), null);
    assert.equal(speakerFromBody("【】空"), null);
  });

  test("stripSpeakerTag は札が無ければそのまま", () => {
    assert.equal(stripSpeakerTag("ふつうの発言"), "ふつうの発言");
    assert.equal(stripSpeakerTag("【営業 佐藤】年額で"), "年額で");
  });
});
