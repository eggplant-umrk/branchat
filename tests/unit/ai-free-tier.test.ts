// 予備の Gemini の無料枠で動かすとき（AI_PROVIDER=gemini）の設定のテスト。
// 2026-11-28 に既定の provider は Claude になった（Gemini は予備で、人が AI_PROVIDER=gemini に切り替える）。
// そのため、この中のテストは AI_PROVIDER=gemini を入れてから確かめる（前は「入れない＝gemini」だった）。
// - AI_FALLBACK の既定は false。Claude のキーが無ければ AI_FALLBACK=true でも Claude を呼ばない
// - Gemini が 429（無料枠の上限）を返したら、再試行を繰り返さず、画面に出す日本語の言葉を返す
// - /api/ai/health に「Claude に切り替わる設定か」を出す（キーの値は出さない）
// 実際の API は呼ばない（URL で Gemini / Claude を見分ける偽の fetch）。

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { afterEach, before, beforeEach, describe, test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type * as AiModule from "@/lib/ai";
import type * as HandlersModule from "@/lib/ai/handlers";
import type { JsonSchema } from "@/lib/ai/types";
import type { Database } from "@/lib/types/database";

// "server-only" は Next.js の外で読むと例外を投げるので、テストの中だけ空のモジュールに差し替える
const nodeRequire = createRequire(__filename);
const serverOnlyPath = nodeRequire.resolve("server-only");
nodeRequire.cache[serverOnlyPath] = { id: serverOnlyPath, filename: serverOnlyPath, loaded: true, exports: {} } as NodeJS.Module;

let ai: typeof AiModule;
let handlers: typeof HandlersModule;
before(async () => {
  ai = await import("@/lib/ai");
  handlers = await import("@/lib/ai/handlers");
});

const ENV_KEYS = [
  "AI_PROVIDER",
  "AI_FALLBACK",
  "GEMINI_API_KEY",
  "ANTHROPIC_API_KEY",
  "GEMINI_MODEL",
  "CLAUDE_MODEL",
  "AI_DAILY_LIMIT",
  "AI_DAILY_COST_LIMIT_USD",
];
let savedEnv: Record<string, string | undefined> = {};
const FAKE_GEMINI_KEY = "test-gemini-key-not-real-1234";
const FAKE_CLAUDE_KEY = "test-anthropic-key-not-real-5678";

beforeEach(() => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  // 予備の Gemini に切り替えた状態：AI_PROVIDER=gemini。AI_FALLBACK は入れない（既定）。Gemini のキーだけ
  process.env.AI_PROVIDER = "gemini";
  process.env.GEMINI_API_KEY = FAKE_GEMINI_KEY;
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

const SCHEMA: JsonSchema = { type: "object", properties: { answer: { type: "string" } }, required: ["answer"] };
const INPUT = { system: "s", prompt: "p", schema: SCHEMA };

function fakeFetch(geminiStatus: number) {
  const hits = { gemini: 0, claude: 0 };
  const fn = async (url: string) => {
    if (url.startsWith("https://generativelanguage.googleapis.com/")) {
      hits.gemini++;
      return new Response(JSON.stringify({ error: { code: geminiStatus, status: "RESOURCE_EXHAUSTED" } }), {
        status: geminiStatus,
      });
    }
    if (url.startsWith("https://api.anthropic.com/")) {
      hits.claude++;
      return Response.json({ content: [{ type: "text", text: JSON.stringify({ answer: "c" }) }], stop_reason: "end_turn" });
    }
    throw new Error(`想定外の URL: ${url}`);
  };
  return { fn, hits };
}

describe("Claude（有料）を呼ばない", () => {
  test("AI_FALLBACK を入れない（既定）なら、Claude のキーがあっても Gemini の 429 で Claude を呼ばない", async () => {
    process.env.ANTHROPIC_API_KEY = FAKE_CLAUDE_KEY;
    const { fn, hits } = fakeFetch(429);
    await assert.rejects(ai.generateJson(INPUT, { fetch: fn }), (e: unknown) => {
      const err = e as { code?: string; provider?: string };
      return err.code === "rate_limited" && err.provider === "gemini";
    });
    assert.deepEqual(hits, { gemini: 1, claude: 0 }, "Gemini は 1 回だけ（再試行しない）、Claude は 0 回");
  });

  test("AI_FALLBACK=true でも、Claude のキーが無ければ Claude を呼ばない", async () => {
    process.env.AI_FALLBACK = "true";
    const { fn, hits } = fakeFetch(429);
    await assert.rejects(ai.generateJson(INPUT, { fetch: fn }));
    assert.deepEqual(hits, { gemini: 1, claude: 0 });
  });

  test("Gemini の 500 でも、既定では Claude を呼ばず、再試行もしない", async () => {
    process.env.ANTHROPIC_API_KEY = FAKE_CLAUDE_KEY;
    const { fn, hits } = fakeFetch(500);
    await assert.rejects(ai.generateJson(INPUT, { fetch: fn }));
    assert.deepEqual(hits, { gemini: 1, claude: 0 });
  });
});

describe("既定の provider", () => {
  test("AI_PROVIDER を入れなければ claude（モデルは claude-haiku-5-5）", () => {
    delete process.env.AI_PROVIDER;
    process.env.ANTHROPIC_API_KEY = FAKE_CLAUDE_KEY;
    const s = ai.getAiStatus();
    assert.equal(s.provider, "claude");
    assert.equal(s.model, "claude-haiku-5-5");
    assert.equal(s.claudeMayBeCalled, true);
    assert.equal(s.fallbackToClaude, false, "Claude から Gemini への自動の切り替えも作らない");
  });

  test("知らない値も claude、gemini と書けば gemini", () => {
    process.env.AI_PROVIDER = "openai";
    assert.equal(ai.getAiStatus().provider, "claude");
    process.env.AI_PROVIDER = " Gemini ";
    assert.equal(ai.getAiStatus().provider, "gemini");
  });
});

describe("Claude に切り替わる設定かの表示（getAiStatus）", () => {
  test("AI_PROVIDER=gemini（Gemini のキーだけ）：切り替わらない・Claude は呼ばれない", () => {
    const s = ai.getAiStatus();
    assert.equal(s.provider, "gemini");
    assert.equal(s.fallback, false);
    assert.equal(s.fallbackToClaude, false);
    assert.equal(s.claudeMayBeCalled, false);
  });

  test("AI_FALLBACK=true でも Claude のキーが無ければ false", () => {
    process.env.AI_FALLBACK = "true";
    const s = ai.getAiStatus();
    assert.equal(s.fallback, true);
    assert.equal(s.fallbackToClaude, false);
    assert.equal(s.claudeMayBeCalled, false);
  });

  test("AI_FALLBACK=true と Claude のキーがそろうと true（有料になりうる）", () => {
    process.env.AI_FALLBACK = "true";
    process.env.ANTHROPIC_API_KEY = FAKE_CLAUDE_KEY;
    const s = ai.getAiStatus();
    assert.equal(s.fallbackToClaude, true);
    assert.equal(s.claudeMayBeCalled, true);
  });
});

// ---------------------------------------------------------------
// Route Handler：429 のときの表示と、health
// ---------------------------------------------------------------
const USER = "a0000000-0000-4000-8000-000000000001";
const PROJECT = "c0000000-0000-4000-8000-000000000003";
const BRANCH = "d0000000-0000-4000-8000-000000000005";
type Row = Record<string, unknown>;

/** handlers が使う範囲だけの偽の Supabase（select / eq / in / order / limit / maybeSingle と RPC の予約） */
function fakeSupabase(): SupabaseClient<Database> {
  const tables: Record<string, Row[]> = {
    branches: [{ id: BRANCH, project_id: PROJECT, title: "見積もりの相談" }],
    main_items: [],
    messages: [{ id: "f0000000-0000-4000-8000-00000000000b", branch_id: BRANCH, user_id: USER, body: "議事録", created_at: "2026-11-10T00:00:01Z" }],
    profiles: [{ id: USER, display_name: "田中" }],
  };
  const query = (rows: Row[]) => {
    let filtered = rows;
    const q = {
      select: () => q,
      eq: (c: string, v: unknown) => ((filtered = filtered.filter((r) => r[c] === v)), q),
      in: (c: string, vs: unknown[]) => ((filtered = filtered.filter((r) => vs.includes(r[c]))), q),
      order: () => q,
      limit: () => q,
      maybeSingle: () => Promise.resolve({ data: filtered[0] ?? null, error: null }),
      then: (ok: (v: { data: Row[]; error: null }) => unknown) => Promise.resolve({ data: filtered, error: null }).then(ok),
    };
    return q;
  };
  return {
    auth: { getUser: async () => ({ data: { user: { id: USER } }, error: null }) },
    from: (t: string) => query(tables[t] ?? []),
    rpc: async (name: string) => {
      if (name === "ai_cost_today") return { data: 0, error: null };
      if (name === "record_ai_cost") return { data: { recorded: true }, error: null };
      return { data: { allowed: true, used: 1, limit: 30, id: "usage-1" }, error: null };
    },
  } as unknown as SupabaseClient<Database>;
}

function post(): Request {
  return new Request("http://localhost/api/ai/merge-draft", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ branchId: BRANCH }),
  });
}

describe("Gemini が 429（無料枠の上限）を返したとき", () => {
  test("429 と「今日の AI の無料枠を使い切りました」を返す。Gemini は 1 回だけ、Claude は呼ばない", async () => {
    process.env.ANTHROPIC_API_KEY = FAKE_CLAUDE_KEY; // キーがあっても、既定では切り替わらない
    const { fn, hits } = fakeFetch(429);
    const res = await handlers.handleMergeDraft(post(), {
      supabase: fakeSupabase(),
      generate: ((input: Parameters<typeof ai.generateJson>[0], options?: Parameters<typeof ai.generateJson>[1]) =>
        ai.generateJson(input, { ...options, fetch: fn })) as typeof ai.generateJson,
    });
    assert.equal(res.status, 429);
    const body = (await res.json()) as { error: string };
    assert.equal(body.error, "今日の AI の無料枠を使い切りました。しばらくしてから試してください。");
    assert.equal(body.error, handlers.GEMINI_FREE_TIER_EXHAUSTED_MESSAGE);
    assert.deepEqual(hits, { gemini: 1, claude: 0 });
  });
});

describe("/api/ai/health", () => {
  test("Claude に切り替わる設定か（true/false）を返し、キーの値は返さない", async () => {
    process.env.ANTHROPIC_API_KEY = FAKE_CLAUDE_KEY;
    const res = await handlers.handleAiHealth({ supabase: fakeSupabase() });
    assert.equal(res.status, 200);
    const text = await res.text();
    const body = JSON.parse(text) as Record<string, unknown>;
    assert.equal(body.fallbackToClaude, false, "AI_FALLBACK が既定（false）なので切り替わらない");
    assert.equal(body.claudeMayBeCalled, false);
    assert.equal(typeof body.fallbackToClaude, "boolean");
    assert.equal(body.costTodayUsd, 0, "今日の合計の金額（数字だけ）");
    assert.equal(body.dailyCostLimitUsd, 10, "上限の既定は 10 ドル");
    // 12/3：公開版の設定を確かめられるよう、上限の数字をすべて返す（環境変数が無ければコードの既定）
    const saved = { d: process.env.AI_DAILY_LIMIT, m: process.env.AI_DEMO_DAILY_LIMIT, cd: process.env.CLAUDE_DAILY_COST_LIMIT_USD, cm: process.env.CLAUDE_MONTHLY_COST_LIMIT_USD };
    if (saved.d === undefined && saved.m === undefined) {
      assert.equal(body.dailyLimit, 30, "1 人 1 日の回数の既定は 30");
      assert.equal(body.demoDailyLimit, 5, "デモの 1 日の回数の既定は 5");
    }
    if (saved.cd === undefined && saved.cm === undefined) {
      assert.equal(body.claudeDailyCostLimitUsd, 0.5);
      assert.equal(body.claudeMonthlyCostLimitUsd, 5);
    }
    assert.ok(!text.includes(FAKE_GEMINI_KEY), "Gemini のキーの値が入っていない");
    assert.ok(!text.includes(FAKE_CLAUDE_KEY), "Claude のキーの値が入っていない");
  });

  test("AI_FALLBACK=true と Claude のキーがそろうと fallbackToClaude が true", async () => {
    process.env.AI_FALLBACK = "true";
    process.env.ANTHROPIC_API_KEY = FAKE_CLAUDE_KEY;
    const res = await handlers.handleAiHealth({ supabase: fakeSupabase() });
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.fallbackToClaude, true);
  });
});
