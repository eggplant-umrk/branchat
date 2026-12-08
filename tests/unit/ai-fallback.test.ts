// lib/ai/index.ts の AI_FALLBACK（Gemini が retryable なエラーで失敗したら Claude）の単体テスト。
// 実際の API は呼ばない（URL で Gemini / Claude を見分ける偽の fetch を渡す）。

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { afterEach, before, beforeEach, describe, test } from "node:test";
import type * as AiModule from "@/lib/ai";
import type { AiProviderError, JsonSchema } from "@/lib/ai/types";

// "server-only" は Next.js の外で読むと例外を投げるので、テストの中だけ空のモジュールに差し替える
const nodeRequire = createRequire(__filename);
const serverOnlyPath = nodeRequire.resolve("server-only");
nodeRequire.cache[serverOnlyPath] = { id: serverOnlyPath, filename: serverOnlyPath, loaded: true, exports: {} } as NodeJS.Module;

let ai: typeof AiModule;
before(async () => {
  ai = await import("@/lib/ai");
});

const ENV_KEYS = ["AI_PROVIDER", "AI_FALLBACK", "GEMINI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_MODEL", "CLAUDE_MODEL"];
let savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  process.env.AI_PROVIDER = "gemini";
  process.env.AI_FALLBACK = "true";
  process.env.GEMINI_API_KEY = "test-gemini-key-not-real";
  process.env.ANTHROPIC_API_KEY = "test-anthropic-key-not-real";
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

const SCHEMA: JsonSchema = {
  type: "object",
  properties: { answer: { type: "string" } },
  required: ["answer"],
};
const INPUT = { system: "s", prompt: "p", schema: SCHEMA };

type Responder = () => Response | Promise<Response>;

function geminiOk(answer: string): Responder {
  return () =>
    Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ answer }) }] }, finishReason: "STOP" }] });
}
function claudeOk(answer: string): Responder {
  return () => Response.json({ content: [{ type: "text", text: JSON.stringify({ answer }) }], stop_reason: "end_turn" });
}
function status(code: number): Responder {
  return () => new Response("error", { status: code });
}

function fakeFetch(gemini: Responder, claude: Responder) {
  const hits = { gemini: 0, claude: 0 };
  const fn = async (url: string) => {
    if (url.startsWith("https://generativelanguage.googleapis.com/")) {
      hits.gemini++;
      return gemini();
    }
    if (url.startsWith("https://api.anthropic.com/")) {
      hits.claude++;
      return claude();
    }
    throw new Error(`想定外の URL: ${url}`);
  };
  return { fn, hits };
}

describe("AI_FALLBACK", () => {
  test("Gemini が成功したら Claude は呼ばない", async () => {
    const { fn, hits } = fakeFetch(geminiOk("g"), claudeOk("c"));
    const result = await ai.generateJson<{ answer: string }>(INPUT, { fetch: fn });
    assert.deepEqual(result, { data: { answer: "g" }, provider: "gemini", model: "gemini-3.5-flash-lite", usage: null });
    assert.deepEqual(hits, { gemini: 1, claude: 0 });
  });

  for (const code of [429, 500, 503]) {
    test(`Gemini が ${code} なら Claude で答える`, async () => {
      const { fn, hits } = fakeFetch(status(code), claudeOk("c"));
      const result = await ai.generateJson<{ answer: string }>(INPUT, { fetch: fn });
      // Claude の既定のモデルは claude-haiku-5-5（安い Haiku 系から）
      assert.deepEqual(result, { data: { answer: "c" }, provider: "claude", model: "claude-haiku-5-5", usage: null });
      assert.deepEqual(hits, { gemini: 1, claude: 1 });
    });
  }

  test("Gemini がタイムアウトしたら Claude で答える", async () => {
    const { fn, hits } = fakeFetch(() => new Promise<Response>(() => {}), claudeOk("c"));
    // 偽の Gemini は返事をしないので、制限時間で打ち切られる。Claude は返事をする
    const result = await ai.generateJson<{ answer: string }>(INPUT, { fetch: fn, timeoutMs: 20 });
    assert.equal(result.provider, "claude");
    assert.deepEqual(hits, { gemini: 1, claude: 1 });
  });

  test("予備の Claude に回せる Gemini は 20 秒で打ち切る（回せないときは各 AI の既定のまま）", () => {
    assert.equal(ai.GEMINI_FALLBACK_TIMEOUT_MS, 20_000);
    assert.equal(ai.primaryTimeoutMs(true), 20_000);
    assert.equal(ai.primaryTimeoutMs(false), undefined);
    assert.equal(ai.primaryTimeoutMs(true, 50), 50);
  });

  test("Gemini の時間切れは 1 つめだけに効き、遅めの Claude は待つ（時間切れも予備へ回す）", async () => {
    const slowClaude: Responder = () => new Promise<Response>((resolve) => setTimeout(() => resolve(claudeOk("c")() as Response), 80));
    const { fn, hits } = fakeFetch(() => new Promise<Response>(() => {}), slowClaude);
    const started = Date.now();
    const result = await ai.generateJson<{ answer: string }>(INPUT, { fetch: fn, primaryTimeoutMs: 30 });
    assert.equal(result.provider, "claude");
    assert.deepEqual(result.data, { answer: "c" });
    assert.deepEqual(hits, { gemini: 1, claude: 1 });
    assert.ok(Date.now() - started < 5_000);
  });

  test("モデル名は環境変数で変えられる", async () => {
    process.env.CLAUDE_MODEL = "claude-sonnet-5-5";
    const { fn } = fakeFetch(status(429), claudeOk("c"));
    const result = await ai.generateJson(INPUT, { fetch: fn });
    assert.equal(result.model, "claude-sonnet-5-5");
  });

  test("afterCall は呼び終わるたびに provider・model・usage を知らせる（失敗した 1 つめも）", async () => {
    const geminiBadWithUsage: Responder = () =>
      Response.json({
        candidates: [{ content: { parts: [{ text: "{}" }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 3 },
      });
    const claudeWithUsage: Responder = () =>
      Response.json({
        content: [{ type: "text", text: JSON.stringify({ answer: "c" }) }],
        stop_reason: "end_turn",
        usage: { input_tokens: 11, output_tokens: 4 },
      });
    const seen: unknown[] = [];
    const afterCall = async (call: unknown) => {
      seen.push(call);
    };
    // 形に合わない → Claude（2026-11-28 から、Gemini の失敗はどの種類でも予備に回す）。Gemini の usage も知らせる
    await ai.generateJson(INPUT, { fetch: fakeFetch(geminiBadWithUsage, claudeWithUsage).fn, afterCall });
    // 429（usage は分からない）→ Claude（usage あり）
    const result = await ai.generateJson(INPUT, { fetch: fakeFetch(status(429), claudeWithUsage).fn, afterCall });
    assert.deepEqual(result.usage, { inputTokens: 11, outputTokens: 4 });
    assert.deepEqual(seen, [
      { provider: "gemini", model: "gemini-3.5-flash-lite", usage: { inputTokens: 7, outputTokens: 3 } },
      { provider: "claude", model: "claude-haiku-5-5", usage: { inputTokens: 11, outputTokens: 4 } },
      { provider: "gemini", model: "gemini-3.5-flash-lite", usage: null },
      { provider: "claude", model: "claude-haiku-5-5", usage: { inputTokens: 11, outputTokens: 4 } },
    ]);
  });

  test("afterCall が例外を投げても AI の結果は返る", async () => {
    const result = await ai.generateJson<{ answer: string }>(INPUT, {
      fetch: fakeFetch(geminiOk("g"), claudeOk("c")).fn,
      afterCall: async () => {
        throw new Error("記録に失敗");
      },
    });
    assert.equal(result.data.answer, "g");
  });

  // 2026-11-28 に変えた：Gemini の失敗はどの種類でも予備の Claude で続ける（持ち主の決まり）
  test("Gemini の応答が形に合わないときも、Claude で続ける", async () => {
    // answer が無い JSON を返す
    const geminiBad: Responder = () =>
      Response.json({ candidates: [{ content: { parts: [{ text: "{}" }] }, finishReason: "STOP" }] });
    const { fn, hits } = fakeFetch(geminiBad, claudeOk("c"));
    const result = await ai.generateJson(INPUT, { fetch: fn });
    assert.equal(result.provider, "claude");
    assert.deepEqual(hits, { gemini: 1, claude: 1 });
  });

  test("Gemini が 400・404（モデル名の誤りなど）のときも、Claude で続ける", async () => {
    for (const code of [400, 404]) {
      const { fn, hits } = fakeFetch(status(code), claudeOk("c"));
      const result = await ai.generateJson(INPUT, { fetch: fn });
      assert.equal(result.provider, "claude");
      assert.deepEqual(hits, { gemini: 1, claude: 1 });
    }
  });

  test("AI_FALLBACK が true でなければフォールバックしない", async () => {
    process.env.AI_FALLBACK = "false";
    const { fn, hits } = fakeFetch(status(429), claudeOk("c"));
    await assert.rejects(ai.generateJson(INPUT, { fetch: fn }), (e: unknown) => {
      assert.equal((e as AiProviderError).code, "rate_limited");
      return true;
    });
    assert.deepEqual(hits, { gemini: 1, claude: 0 });
  });

  test("Claude のキーが無ければフォールバックしない", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const { fn, hits } = fakeFetch(status(429), claudeOk("c"));
    await assert.rejects(ai.generateJson(INPUT, { fetch: fn }), (e: unknown) => {
      assert.equal((e as AiProviderError).provider, "gemini");
      return true;
    });
    assert.deepEqual(hits, { gemini: 1, claude: 0 });
  });

  // 2026-11-28 に変えた：公開先の環境変数の入れ忘れでも止まらないよう、キーが無いときも予備の Claude で続ける
  test("Gemini のキーが無いとき（missing_key）も、Claude のキーがあれば Claude で続ける", async () => {
    delete process.env.GEMINI_API_KEY;
    const { fn, hits } = fakeFetch(geminiOk("g"), claudeOk("c"));
    const result = await ai.generateJson(INPUT, { fetch: fn });
    assert.equal(result.provider, "claude");
    assert.deepEqual(hits, { gemini: 0, claude: 1 });
  });

  test("Claude も失敗したら Claude のエラーを投げる", async () => {
    const { fn, hits } = fakeFetch(status(503), status(529));
    await assert.rejects(ai.generateJson(INPUT, { fetch: fn }), (e: unknown) => {
      assert.equal((e as AiProviderError).provider, "claude");
      assert.equal((e as AiProviderError).code, "unavailable");
      return true;
    });
    assert.deepEqual(hits, { gemini: 1, claude: 1 });
  });

  test("Claude を呼ぶ直前に beforeFallback が呼ばれる（provider は claude）", async () => {
    const order: string[] = [];
    const { fn, hits } = fakeFetch(status(429), () => {
      order.push("claude");
      return claudeOk("c")();
    });
    const result = await ai.generateJson<{ answer: string }>(INPUT, {
      fetch: fn,
      beforeFallback: async (provider) => {
        order.push(`before:${provider}`);
        assert.equal(hits.claude, 0, "Claude を呼ぶ前");
      },
    });
    assert.equal(result.provider, "claude");
    assert.deepEqual(order, ["before:claude", "claude"]);
  });

  test("beforeFallback が例外を投げたら Claude は呼ばず、その例外を投げる（上限を超えていたとき）", async () => {
    const { fn, hits } = fakeFetch(status(503), claudeOk("c"));
    const limit = new Error("上限");
    await assert.rejects(
      ai.generateJson(INPUT, {
        fetch: fn,
        beforeFallback: async () => {
          throw limit;
        },
      }),
      (e: unknown) => e === limit,
    );
    assert.deepEqual(hits, { gemini: 1, claude: 0 });
  });

  test("フォールバックしないときは beforeFallback を呼ばない", async () => {
    let called = 0;
    const beforeFallback = async () => {
      called++;
    };
    await ai.generateJson(INPUT, { fetch: fakeFetch(geminiOk("g"), claudeOk("c")).fn, beforeFallback });
    process.env.AI_FALLBACK = "false";
    await assert.rejects(ai.generateJson(INPUT, { fetch: fakeFetch(status(400), claudeOk("c")).fn, beforeFallback }));
    await assert.rejects(ai.generateJson(INPUT, { fetch: fakeFetch(status(429), claudeOk("c")).fn, beforeFallback }));
    assert.equal(called, 0);
  });

  test("AI_PROVIDER=claude のときは Gemini へフォールバックしない", async () => {
    process.env.AI_PROVIDER = "claude";
    const { fn, hits } = fakeFetch(geminiOk("g"), status(429));
    await assert.rejects(ai.generateJson(INPUT, { fetch: fn }));
    assert.deepEqual(hits, { gemini: 0, claude: 1 });
  });
});
