import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEMO_PROJECT_STORAGE_KEY,
  DEMO_RESET_HREF,
  demoHref,
  parseDemoReset,
  parseDemoScene,
  DEMO_SCENE_STORAGE_KEY,
  TOUR_DONE_SCENES_STORAGE_KEY,
  addSeenScene,
  parseSeenScenes,
  tourOnEnter,
} from "../../components/demo/demoScene";

test("場面を言わないときは null（持っているデモをそのまま開く）", () => {
  assert.equal(parseDemoScene(null), null);
  assert.equal(parseDemoScene(undefined), null);
});

test("sales・pta・dev はその場面", () => {
  assert.equal(parseDemoScene("sales"), "sales");
  assert.equal(parseDemoScene("pta"), "pta");
  assert.equal(parseDemoScene("dev"), "dev");
});

test("知らない値・空・大文字は営業", () => {
  assert.equal(parseDemoScene("xyz"), "sales");
  assert.equal(parseDemoScene(""), "sales");
  assert.equal(parseDemoScene("PTA"), "sales");
});

test("場面のデモの入口の URL", () => {
  assert.equal(demoHref("pta"), "/demo?scene=pta");
});

test("「入り直す」は reset=1 で、今の場面の見本を作り直す", () => {
  assert.equal(DEMO_RESET_HREF, "/demo?reset=1");
  assert.equal(parseDemoReset("1"), true);
  assert.equal(parseDemoReset(null), false);
  assert.equal(parseDemoReset("0"), false);
  assert.ok(DEMO_PROJECT_STORAGE_KEY.startsWith("branchchat:"));
});

test("使い方の案内は、その場面で最後まで終えるまで、入るたびに最初から出す", () => {
  // 初めて・飛ばした・途中（終えた場面の一覧に無い）：最初から出す
  assert.equal(tourOnEnter([], "pta"), "restart");
  assert.equal(tourOnEnter(["dev"], "pta"), "restart");
  // 最後まで終えた場面：出さない
  assert.equal(tourOnEnter(["pta"], "pta"), "quiet");
  assert.equal(tourOnEnter(["pta", "dev"], "dev"), "quiet");
});

test("覚えた場面の一覧の読み書き", () => {
  assert.ok(TOUR_DONE_SCENES_STORAGE_KEY.startsWith("branchchat:"));
  assert.ok(DEMO_SCENE_STORAGE_KEY.startsWith("branchchat:"));
  assert.deepEqual(parseSeenScenes(null), []);
  assert.deepEqual(parseSeenScenes("こわれた"), []);
  assert.deepEqual(parseSeenScenes('{"a":1}'), []);
  assert.deepEqual(parseSeenScenes('["dev","xyz","pta"]'), ["pta", "dev"]);
  assert.deepEqual(addSeenScene(["pta"], "pta"), ["pta"]);
  assert.deepEqual(addSeenScene(["pta"], "dev"), ["pta", "dev"]);
});
