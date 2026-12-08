// 第3周の確かめで見つかった 2 つの不具合の直しのテスト
// 1. 同じタブを開いたまま夜を越すと「前回から」が進まない（覚えた時刻を無期限に使っていた）
// 2. 見直し日を延ばすと、自分待ちの待たせた日数が 0 に戻る（起点が updated_at だった）

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  STORED_SINCE_MAX_AGE_MS,
  readStoredSince,
  storeSince,
  type SinceStorage,
} from "@/components/digest/sinceStorage";
import { buildWaitingList } from "@/lib/waiting";

function memoryStorage(): SinceStorage {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

const P = "c0000000-0000-4000-8000-000000000001";
const NIGHT = Date.parse("2026-11-27T23:00:00+09:00");

test("覚えた前回の時刻は、30 分以内なら使い回す（読み込み直しで一覧が消えない）", () => {
  const s = memoryStorage();
  storeSince(P, "2026-11-27T10:00:00Z", s, NIGHT);
  assert.deepEqual(readStoredSince(P, s, NIGHT + 5 * 60 * 1000), { since: "2026-11-27T10:00:00Z" });
});

test("覚えてから 30 分を過ぎたら使わない（夜を越したら新しい前回を受け取る）", () => {
  const s = memoryStorage();
  storeSince(P, "2026-11-27T10:00:00Z", s, NIGHT);
  assert.equal(readStoredSince(P, s, NIGHT + STORED_SINCE_MAX_AGE_MS + 1), null);
  assert.equal(readStoredSince(P, s, NIGHT + 8 * 60 * 60 * 1000), null, "翌朝");
});

test("覚えた時刻が無い古い形のものと、未来の時刻のものは使わない", () => {
  const s = memoryStorage();
  s.setItem(`branchchat:digest-since:${P}`, JSON.stringify({ since: "2026-11-27T10:00:00Z" }));
  assert.equal(readStoredSince(P, s, NIGHT), null);
  storeSince(P, "2026-11-27T10:00:00Z", s, NIGHT + 60 * 60 * 1000);
  assert.equal(readStoredSince(P, s, NIGHT), null);
});

test("自分待ちの起点は作られた時刻：見直し日を延ばして updated_at が進んでも 0 日に戻らない", () => {
  const now = new Date("2026-11-28T07:00:00+09:00");
  const list = buildWaitingList(
    {
      projectId: P,
      userId: "u1",
      isOwner: false,
      mainItems: [
        {
          id: "i1",
          project_id: P,
          kind: "pending",
          title: "3 日前からの保留",
          status: "open",
          ball_holder_id: "u1",
          next_review_date: "2026-12-05",
          due_date: null,
          created_at: "2026-11-25T07:00:00+09:00",
          updated_at: "2026-11-28T06:59:00+09:00",
        },
        {
          id: "i2",
          project_id: P,
          kind: "pending",
          title: "昨日からの保留",
          status: "open",
          ball_holder_id: "u1",
          next_review_date: null,
          due_date: null,
          created_at: "2026-11-27T07:00:00+09:00",
          updated_at: "2026-11-27T07:00:00+09:00",
        },
      ],
      mergeRequests: [],
      branches: [],
    },
    now,
  );
  assert.deepEqual(
    list.map((e) => e.id),
    ["i1", "i2"],
    "見直し日を延ばした i1 が、下に沈まず先頭のまま",
  );
  assert.equal(list[0].waitingDays, 3);
});
