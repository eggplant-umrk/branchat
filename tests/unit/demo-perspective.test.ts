import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_DEMO_SESSIONS,
  canSwitch,
  currentPerspective,
  needsPartner,
  otherPerspective,
  parseDemoSessions,
  perspectiveLabels,
  type DemoSessions,
} from "../../components/demo/demoPerspective";

// デモの視点の切り替え（第7周）の、画面に依らない部分

const owner = { userId: "u-owner", accessToken: "a1", refreshToken: "r1" };
const member = { userId: "u-member", accessToken: "a2", refreshToken: "r2" };
const ready: DemoSessions = {
  projectId: "p1",
  scene: "sales",
  owner,
  member,
  memberProjectId: "p1",
  active: "owner",
};

test("役割の名前は場面で変わる。dev は切り替え無し", () => {
  assert.deepEqual(perspectiveLabels("sales"), { member: "営業", owner: "PM" });
  assert.deepEqual(perspectiveLabels("pta"), { member: "役員", owner: "会長" });
  assert.equal(perspectiveLabels("dev"), null);
  assert.equal(perspectiveLabels(null), null);
  assert.equal(needsPartner("sales"), true);
  assert.equal(needsPartner("pta"), true);
  assert.equal(needsPartner("dev"), false);
});

test("覚えたものを読む：壊れている・足りないものは捨てる", () => {
  assert.deepEqual(parseDemoSessions(null), EMPTY_DEMO_SESSIONS);
  assert.deepEqual(parseDemoSessions("{"), EMPTY_DEMO_SESSIONS);
  assert.equal(parseDemoSessions("[]").owner, null);
  assert.deepEqual(parseDemoSessions(JSON.stringify(ready)), ready);
  // トークンが欠けた人は捨てる
  const broken = parseDemoSessions(
    JSON.stringify({ ...ready, member: { userId: "x", accessToken: "", refreshToken: "r" } }),
  );
  assert.equal(broken.member, null);
  assert.equal(broken.memberProjectId, null);
  // 知らない場面は null
  assert.equal(parseDemoSessions(JSON.stringify({ ...ready, scene: "zzz" })).scene, null);
  // 2 人が同じ人なら 2 人目は捨てる
  assert.equal(parseDemoSessions(JSON.stringify({ ...ready, member: owner })).member, null);
  // 2 人目がいなければ、いまの視点は owner
  assert.equal(parseDemoSessions(JSON.stringify({ ...ready, member: null, active: "member" })).active, "owner");
});

test("切り替えを出すのは、2 人とも覚えていて、2 人目が今のデモに入っていて、どちらかでログインしているとき", () => {
  assert.equal(canSwitch(ready, "u-owner"), true);
  assert.equal(canSwitch(ready, "u-member"), true);
  assert.equal(canSwitch(ready, "someone"), false);
  assert.equal(canSwitch(ready, null), false);
  assert.equal(canSwitch({ ...ready, scene: "dev" }, "u-owner"), false);
  assert.equal(canSwitch({ ...ready, member: null }, "u-owner"), false);
  // 入り直したあと、2 人目がまだ新しいプロジェクトに入っていない
  assert.equal(canSwitch({ ...ready, projectId: "p2" }, "u-owner"), false);
});

test("いまの視点と相手の視点", () => {
  assert.equal(currentPerspective(ready, "u-owner"), "owner");
  assert.equal(currentPerspective(ready, "u-member"), "member");
  assert.equal(currentPerspective(ready, "x"), null);
  assert.equal(otherPerspective("owner"), "member");
  assert.equal(otherPerspective("member"), "owner");
});
