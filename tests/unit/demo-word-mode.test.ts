import { test } from "node:test";
import assert from "node:assert/strict";
import {
  WORD_MODE_AUTO_STORAGE_KEY,
  WORD_MODE_CHOSEN_STORAGE_KEY,
  wordModeOnEnter,
} from "../../components/demo/demoWordMode";

// 第8周 F10：開発者の場面のデモは最初からエンジニアモード。人が切り替えたあとは変えない

test("dev の場面に入ると、エンジニアモードにする", () => {
  assert.equal(wordModeOnEnter("dev", { chosen: false, auto: false }), "engineer");
  assert.equal(wordModeOnEnter("dev", { chosen: false, auto: true }), "engineer");
});

test("営業・PTA は今の言葉のまま（何も変えない）", () => {
  assert.equal(wordModeOnEnter("sales", { chosen: false, auto: false }), null);
  assert.equal(wordModeOnEnter("pta", { chosen: false, auto: false }), null);
});

test("dev で自動でエンジニアモードにしたあと、ほかの場面に入ると今の言葉に戻す", () => {
  assert.equal(wordModeOnEnter("sales", { chosen: false, auto: true }), "plain");
  assert.equal(wordModeOnEnter("pta", { chosen: false, auto: true }), "plain");
});

test("人が切り替えたあとは、どの場面でも変えない", () => {
  for (const scene of ["dev", "sales", "pta"] as const) {
    assert.equal(wordModeOnEnter(scene, { chosen: true, auto: false }), null);
    assert.equal(wordModeOnEnter(scene, { chosen: true, auto: true }), null);
  }
});

test("ブラウザに覚えるキーは branchchat: で始める", () => {
  assert.ok(WORD_MODE_CHOSEN_STORAGE_KEY.startsWith("branchchat:"));
  assert.ok(WORD_MODE_AUTO_STORAGE_KEY.startsWith("branchchat:"));
});
