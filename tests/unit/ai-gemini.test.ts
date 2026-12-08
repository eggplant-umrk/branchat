// Gemini の provider の単体テスト。実際の API は呼ばない（偽の fetch を渡す）。

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, describe, test } from "node:test";
import type * as GeminiModule from "@/lib/ai/providers/gemini";
import type { AiProviderError, JsonSchema } from "@/lib/ai/types";

// "server-only" は Next.js の外で読むと例外を投げるので、テストの中だけ空のモジュールに差し替える
const nodeRequire = createRequire(__filename);
const serverOnlyPath = nodeRequire.resolve("server-only");
nodeRequire.cache[serverOnlyPath] = { id: serverOnlyPath, filename: serverOnlyPath, loaded: true, exports: {} } as NodeJS.Module;

let gemini: typeof GeminiModule;
before(async () => {
  gemini = await import("@/lib/ai/providers/gemini");
});

const SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    items: { type: "array", items: { type: "string" } },
    kind: { type: "string", enum: ["a", "b"] },
  },
  required: ["items"],
};

const INPUT = { system: "指示です", prompt: "入力です", schema: SCHEMA, temperature: 0.2, maxOutputTokens: 1000 };
const FAKE_KEY = "test-gemini-key-not-real";

type Call = { url: string; init: RequestInit };

function fakeFetch(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fn = async (url: string, init: RequestInit) => {
    const call = { url, init };
    calls.push(call);
    return respond(call);
  };
  return { fn, calls };
}

function okBody(text: string, extra: Record<string, unknown> = {}) {
  return Response.json({
    candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: "STOP", ...extra }],
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
  });
}

async function expectError(promise: Promise<unknown>, code: string, retryable: boolean) {
  await assert.rejects(promise, (error: unknown) => {
    const e = error as AiProviderError;
    assert.equal(e.name, "AiProviderError");
    assert.equal(e.provider, "gemini");
    assert.equal(e.code, code);
    assert.equal(e.retryable, retryable);
    assert.ok(!e.message.includes(FAKE_KEY), "エラーの文言にキーが入っていない");
    return true;
  });
}

describe("Gemini：リクエストの形", () => {
  test("generateContent の URL・ヘッダー・本文", async () => {
    const { fn, calls } = fakeFetch(() => okBody('{"items":["x"]}'));
    const provider = gemini.createGeminiProvider("gemini-3.5-flash-lite", { fetch: fn, apiKey: FAKE_KEY });
    await provider.generateJson(INPUT);

    assert.equal(calls.length, 1);
    const { url, init } = calls[0];
    assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent");
    assert.ok(!url.includes(FAKE_KEY), "キーは URL に入れない");
    assert.equal(init.method, "POST");
    const headers = init.headers as Record<string, string>;
    assert.equal(headers["x-goog-api-key"], FAKE_KEY);
    assert.equal(headers["content-type"], "application/json");

    const body = JSON.parse(init.body as string);
    assert.deepEqual(body.systemInstruction, { parts: [{ text: "指示です" }] });
    assert.deepEqual(body.contents, [{ role: "user", parts: [{ text: "入力です" }] }]);
    assert.equal(body.generationConfig.responseMimeType, "application/json");
    assert.equal(body.generationConfig.temperature, 0.2);
    assert.equal(body.generationConfig.maxOutputTokens, 1000);
    assert.deepEqual(body.generationConfig.responseSchema, {
      type: "OBJECT",
      properties: {
        items: { type: "ARRAY", items: { type: "STRING" } },
        kind: { type: "STRING", enum: ["a", "b"] },
      },
      propertyOrdering: ["items", "kind"],
      required: ["items"],
    });
  });

  test("temperature と maxOutputTokens を省略したら送らない", () => {
    const body = gemini.buildGeminiRequest({ system: "s", prompt: "p", schema: SCHEMA });
    const config = body.generationConfig as Record<string, unknown>;
    assert.ok(!("temperature" in config));
    assert.ok(!("maxOutputTokens" in config));
  });

  test("考える量を小さくする（thinkingConfig.thinkingLevel）", async () => {
    const { fn, calls } = fakeFetch(() => okBody('{"items":["x"]}'));
    await gemini.createGeminiProvider("gemini-3.5-flash-lite", { fetch: fn, apiKey: FAKE_KEY }).generateJson(INPUT);
    const body = JSON.parse(calls[0].init.body as string);
    assert.deepEqual(body.generationConfig.thinkingConfig, { thinkingLevel: "MINIMAL" });

    // 既定のモデル（gemini-3.5-flash-lite）でも MINIMAL
    const config = gemini.buildGeminiRequest({ system: "s", prompt: "p", schema: SCHEMA }).generationConfig as Record<
      string,
      unknown
    >;
    assert.deepEqual(config.thinkingConfig, { thinkingLevel: "MINIMAL" });
  });

  test("モデルごとの考える量：MINIMAL が使えないモデルは LOW、Gemini 2.x は送らない", () => {
    assert.equal(gemini.geminiThinkingLevel("gemini-3.1-flash-lite"), "MINIMAL");
    assert.equal(gemini.geminiThinkingLevel("gemini-3.6-flash"), "MINIMAL");
    assert.equal(gemini.geminiThinkingLevel("gemini-3-flash-preview"), "MINIMAL");
    assert.equal(gemini.geminiThinkingLevel("gemini-3.8-flash"), "LOW");
    assert.equal(gemini.geminiThinkingLevel("gemini-3.1-pro-preview"), "LOW");
    assert.equal(gemini.geminiThinkingLevel("gemini-4-neon"), "LOW");
    assert.equal(gemini.geminiThinkingLevel("gemini-2.5-flash"), undefined);
    const config = gemini.buildGeminiRequest({ system: "s", prompt: "p", schema: SCHEMA }, "gemini-2.5-flash")
      .generationConfig as Record<string, unknown>;
    assert.ok(!("thinkingConfig" in config));
  });
});

describe("Gemini：応答の読み取り", () => {
  test("parts の text をつないで JSON として返す（thought は除く）", async () => {
    const { fn } = fakeFetch(() =>
      Response.json({
        candidates: [
          {
            content: { parts: [{ text: "考え中", thought: true }, { text: '{"items":' }, { text: '["a","b"]}' }] },
            finishReason: "STOP",
          },
        ],
      }),
    );
    const provider = gemini.createGeminiProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    const { data, usage } = await provider.generateJson<{ items: string[] }>(INPUT);
    assert.deepEqual(data, { items: ["a", "b"] });
    assert.equal(usage, null, "usageMetadata が無ければ null");
  });

  test("usageMetadata を input・output のトークン数にして返す（考えた分 thoughtsTokenCount も出力に入れる）", async () => {
    const { fn } = fakeFetch(() =>
      Response.json({
        candidates: [{ content: { parts: [{ text: '{"items":[]}' }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, thoughtsTokenCount: 30, totalTokenCount: 150 },
      }),
    );
    const provider = gemini.createGeminiProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    const result = await provider.generateJson(INPUT);
    assert.deepEqual(result.usage, { inputTokens: 100, outputTokens: 50 });
  });

  test("形に合わないときも、エラーに usage を付ける", async () => {
    const { fn } = fakeFetch(() => okBody('{"items":"文字列"}'));
    const provider = gemini.createGeminiProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    await assert.rejects(provider.generateJson(INPUT), (error: unknown) => {
      assert.deepEqual((error as AiProviderError).usage, { inputTokens: 10, outputTokens: 5 });
      return true;
    });
  });

  test("schema に合わない JSON は invalid_output", async () => {
    const { fn } = fakeFetch(() => okBody('{"items":"文字列"}'));
    const provider = gemini.createGeminiProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    await expectError(provider.generateJson(INPUT), "invalid_output", false);
  });

  test("enum にない値は invalid_output", async () => {
    const { fn } = fakeFetch(() => okBody('{"items":[],"kind":"z"}'));
    const provider = gemini.createGeminiProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    await expectError(provider.generateJson(INPUT), "invalid_output", false);
  });

  test("JSON でない文字列は invalid_output", async () => {
    const { fn } = fakeFetch(() => okBody("はい、こちらです"));
    const provider = gemini.createGeminiProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    await expectError(provider.generateJson(INPUT), "invalid_output", false);
  });

  test("MAX_TOKENS で切れたら invalid_output", async () => {
    const { fn } = fakeFetch(() =>
      Response.json({ candidates: [{ content: { parts: [{ text: '{"items":[' }] }, finishReason: "MAX_TOKENS" }] }),
    );
    const provider = gemini.createGeminiProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    await expectError(provider.generateJson(INPUT), "invalid_output", false);
  });

  test("入力が止められた（promptFeedback.blockReason）は invalid_output", async () => {
    const { fn } = fakeFetch(() => Response.json({ promptFeedback: { blockReason: "SAFETY" } }));
    const provider = gemini.createGeminiProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    await expectError(provider.generateJson(INPUT), "invalid_output", false);
  });
});

describe("Gemini：エラーの分類", () => {
  test("キーが無ければ missing_key（fetch は呼ばない）", async () => {
    const saved = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const { fn, calls } = fakeFetch(() => okBody("{}"));
      const provider = gemini.createGeminiProvider("m", { fetch: fn });
      await expectError(provider.generateJson(INPUT), "missing_key", false);
      assert.equal(calls.length, 0);
    } finally {
      if (saved !== undefined) process.env.GEMINI_API_KEY = saved;
    }
  });

  test("429 は retryable な rate_limited", async () => {
    const { fn } = fakeFetch(() => Response.json({ error: { code: 429, status: "RESOURCE_EXHAUSTED" } }, { status: 429 }));
    const provider = gemini.createGeminiProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    await expectError(provider.generateJson(INPUT), "rate_limited", true);
  });

  for (const status of [500, 503, 504]) {
    test(`${status} は retryable な unavailable`, async () => {
      const { fn } = fakeFetch(() => new Response("error", { status }));
      const provider = gemini.createGeminiProvider("m", { fetch: fn, apiKey: FAKE_KEY });
      await expectError(provider.generateJson(INPUT), "unavailable", true);
    });
  }

  test("400 は retryable でない", async () => {
    const { fn } = fakeFetch(() => Response.json({ error: { code: 400 } }, { status: 400 }));
    const provider = gemini.createGeminiProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    await expectError(provider.generateJson(INPUT), "unknown", false);
  });

  test("403（キーが正しくない）は retryable でない", async () => {
    const { fn } = fakeFetch(() => Response.json({ error: { code: 403 } }, { status: 403 }));
    const provider = gemini.createGeminiProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    await expectError(provider.generateJson(INPUT), "unknown", false);
  });

  test("タイムアウトは retryable な unavailable", async () => {
    const { fn } = fakeFetch(
      ({ init }) =>
        new Promise<Response>((_, reject) => {
          init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
    );
    const provider = gemini.createGeminiProvider("m", { fetch: fn, apiKey: FAKE_KEY, timeoutMs: 20 });
    await expectError(provider.generateJson(INPUT), "unavailable", true);
  });

  test("接続できない（fetch が例外）は retryable な unavailable", async () => {
    const { fn } = fakeFetch(() => {
      throw new TypeError("fetch failed");
    });
    const provider = gemini.createGeminiProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    await expectError(provider.generateJson(INPUT), "unavailable", true);
  });
});
