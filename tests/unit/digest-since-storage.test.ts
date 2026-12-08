// components/digest/sinceStorage.ts（前回の時刻をタブごと・プロジェクトごとに覚える）の単体テスト

import assert from "node:assert/strict";
import { test } from "node:test";
import { readStoredSince, sinceScope, storeSince, type SinceStorage } from "@/components/digest/sinceStorage";

function memoryStorage(): SinceStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

const P1 = "c0000000-0000-4000-8000-000000000001";
const P2 = "c0000000-0000-4000-8000-000000000002";

test("覚えた前回の時刻を、同じプロジェクトでは読み出せる（読み込み直しても同じ一覧になる）", () => {
  const s = memoryStorage();
  storeSince(P1, "2026-11-27T10:00:00.123456+00:00", s);
  assert.deepEqual(readStoredSince(P1, s), { since: "2026-11-27T10:00:00.123456+00:00" });
  assert.deepEqual(readStoredSince(P1, s), { since: "2026-11-27T10:00:00.123456+00:00" }, "何度読んでも同じ");
});

test("プロジェクトごとに別々に覚える", () => {
  const s = memoryStorage();
  storeSince(P1, "2026-11-27T10:00:00Z", s);
  assert.equal(readStoredSince(P2, s), null);
  storeSince(P2, "2026-11-20T00:00:00Z", s);
  assert.deepEqual(readStoredSince(P1, s), { since: "2026-11-27T10:00:00Z" });
  assert.deepEqual(readStoredSince(P2, s), { since: "2026-11-20T00:00:00Z" });
});

test("初めて開いた（null）も覚える", () => {
  const s = memoryStorage();
  storeSince(P1, null, s);
  assert.deepEqual(readStoredSince(P1, s), { since: null });
});

test("形の違う値・壊れた値は無かったことにする", () => {
  const s = memoryStorage();
  for (const raw of ["{", "123", "null", '{"since": 5}', '{"other": "x"}']) {
    s.data.clear();
    s.data.set(`branchchat:digest-since:${P1}`, raw);
    assert.equal(readStoredSince(P1, s), null, raw);
  }
});

test("sessionStorage が使えなくても例外を投げない", () => {
  const broken: SinceStorage = {
    getItem: () => {
      throw new Error("SecurityError");
    },
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  };
  assert.doesNotThrow(() => storeSince(P1, "2026-11-27T10:00:00Z", broken));
  assert.equal(readStoredSince(P1, broken), null);
  // window の無いところ（既定の入れ物が無い）でも動く
  assert.doesNotThrow(() => storeSince(P1, "2026-11-27T10:00:00Z"));
  assert.equal(readStoredSince(P1), null);
});

test("同じプロジェクトでも人ごとに別々に覚える（デモの視点の切り替えで、2 人の「前回」が混ざらない。第8周 H6）", () => {
  const s = memoryStorage();
  const member = sinceScope(P1, "u-member");
  const owner = sinceScope(P1, "u-owner");
  assert.notEqual(member, owner);
  // 営業（出す側）が先に開いて覚える
  storeSince(member, "2026-11-27T10:00:00Z", s);
  // PM（反映する側）に切り替えても、営業の前回は使わない
  assert.equal(readStoredSince(owner, s), null);
  storeSince(owner, null, s);
  // 営業に戻ると、営業の前回のまま（PM の「初めて開いた」に上書きされない）
  assert.deepEqual(readStoredSince(member, s), { since: "2026-11-27T10:00:00Z" });
  assert.deepEqual(readStoredSince(owner, s), { since: null });
});

test("人が分からないときは、プロジェクトだけで覚える", () => {
  assert.equal(sinceScope(P1, null), P1);
  assert.equal(sinceScope(P1, undefined), P1);
  assert.equal(sinceScope(P1, ""), P1);
});
