// components/branch/branchRead.ts（話し合いを読んだ印をまとめて付ける）の単体テスト

import assert from "node:assert/strict";
import { test } from "node:test";
import { createReadMarker } from "@/components/branch/branchRead";

const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

/** 呼ばれた順に覚え、finish() を呼ぶまで終わらない偽の呼び出し */
function fakeCall() {
  const calls: string[] = [];
  const waiting: (() => void)[] = [];
  return {
    calls,
    call: (id: string) => {
      calls.push(id);
      return new Promise<void>((resolve) => waiting.push(resolve));
    },
    finish: async () => {
      waiting.shift()?.();
      await nextTurn();
    },
  };
}

test("呼び出し中に何度頼まれても、終わってから 1 回だけ呼び直す", async () => {
  const fake = fakeCall();
  const marker = createReadMarker(fake.call);
  marker.mark("a");
  marker.mark("a");
  marker.mark("a");
  assert.deepEqual(fake.calls, ["a"]);
  await fake.finish();
  assert.deepEqual(fake.calls, ["a", "a"]);
  await fake.finish();
  assert.deepEqual(fake.calls, ["a", "a"]);
  // 終わったあとは、また付けられる
  marker.mark("a");
  assert.equal(fake.calls.length, 3);
});

test("違う話し合いは、待たずに付ける", () => {
  const fake = fakeCall();
  const marker = createReadMarker(fake.call);
  marker.mark("a");
  marker.mark("b");
  assert.deepEqual(fake.calls, ["a", "b"]);
});

test("settled：途中の印が終わるまで待つ。無ければすぐ終わり、長すぎれば時間で打ち切る", async () => {
  const fake = fakeCall();
  const marker = createReadMarker(fake.call);
  await marker.settled();
  marker.mark("a");
  let done = false;
  const waiting = marker.settled().then(() => {
    done = true;
  });
  await nextTurn();
  assert.equal(done, false);
  await fake.finish();
  await waiting;
  assert.equal(done, true);
  marker.mark("a");
  await marker.settled(10);
});

test("付けられなくても例外にせず、次は付けられる", async () => {
  let calls = 0;
  const marker = createReadMarker(async () => {
    calls += 1;
    throw new Error("通信が切れた");
  });
  marker.mark("a");
  await marker.settled();
  marker.mark("a");
  await marker.settled();
  assert.equal(calls, 2);
});
