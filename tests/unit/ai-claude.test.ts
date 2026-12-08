// Claude の provider の単体テスト。実際の API は呼ばない（公式の SDK の fetch オプションに偽の fetch を渡す）。

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, describe, test } from "node:test";
import type * as ClaudeModule from "@/lib/ai/providers/claude";
import type { AiProviderError, JsonSchema } from "@/lib/ai/types";

// "server-only" は Next.js の外で読むと例外を投げるので、テストの中だけ空のモジュールに差し替える
const nodeRequire = createRequire(__filename);
const serverOnlyPath = nodeRequire.resolve("server-only");
nodeRequire.cache[serverOnlyPath] = { id: serverOnlyPath, filename: serverOnlyPath, loaded: true, exports: {} } as NodeJS.Module;

let claude: typeof ClaudeModule;
before(async () => {
  claude = await import("@/lib/ai/providers/claude");
});

const SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: { type: "object", properties: { title: { type: "string" } }, required: ["title"] },
    },
    note: { type: "string", nullable: true },
  },
  required: ["items"],
};

const INPUT = { system: "指示です", prompt: "入力です", schema: SCHEMA, temperature: 0.2, maxOutputTokens: 2000 };
const FAKE_KEY = "test-anthropic-key-not-real";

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

function okBody(text: string, stopReason = "end_turn") {
  return Response.json({
    id: "msg_test",
    type: "message",
    role: "assistant",
    content: [
      { type: "thinking", thinking: "", signature: "x" },
      { type: "text", text },
    ],
    stop_reason: stopReason,
    usage: { input_tokens: 10, output_tokens: 5 },
  });
}

async function expectError(promise: Promise<unknown>, code: string, retryable: boolean) {
  await assert.rejects(promise, (error: unknown) => {
    const e = error as AiProviderError;
    assert.equal(e.name, "AiProviderError");
    assert.equal(e.provider, "claude");
    assert.equal(e.code, code);
    assert.equal(e.retryable, retryable);
    assert.ok(!e.message.includes(FAKE_KEY), "エラーの文言にキーが入っていない");
    return true;
  });
}

describe("Claude：リクエストの形", () => {
  test("Messages API の URL・ヘッダー・本文（構造化出力）", async () => {
    const { fn, calls } = fakeFetch(() => okBody('{"items":[{"title":"a"}]}'));
    const provider = claude.createClaudeProvider("claude-sonnet-5-5", { fetch: fn, apiKey: FAKE_KEY });
    await provider.generateJson(INPUT);

    assert.equal(calls.length, 1);
    const { url, init } = calls[0];
    assert.equal(url, "https://api.anthropic.com/v1/messages");
    assert.equal(init.method, "POST");
    // SDK が付けるヘッダー（Headers のこともあるので Headers に通して読む）
    const headers = new Headers(init.headers);
    // この版の SDK はキーを Authorization: Bearer で送る
    assert.equal(headers.get("authorization"), `Bearer ${FAKE_KEY}`);
    assert.equal(headers.get("anthropic-version"), "2026-10-21");
    assert.equal(headers.get("content-type"), "application/json");
    assert.equal(headers.get("x-stainless-retry-count"), "0", "1 回目の呼び出し（再試行ではない）");

    const body = JSON.parse(init.body as string);
    assert.equal(body.model, "claude-sonnet-5-5");
    // 考える過程も max_tokens に含まれるので、呼ぶ側が 2000 を渡しても 16000 を下回らない
    assert.equal(body.max_tokens, 16000);
    assert.equal(body.system, "指示です");
    assert.deepEqual(body.messages, [{ role: "user", content: "入力です" }]);
    assert.ok(!("temperature" in body), "temperature は送らない（2026-10-21 では 400 になる）");
    assert.deepEqual(body.output_config, {
      effort: "low",
      format: {
        type: "json_schema",
        schema: {
          type: "object",
          properties: {
            items: {
              type: "array",
              items: {
                type: "object",
                properties: { title: { type: "string" } },
                required: ["title"],
                additionalProperties: false,
              },
            },
            note: { anyOf: [{ type: "string" }, { type: "null" }] },
          },
          required: ["items"],
          additionalProperties: false,
        },
      },
    });
  });

  test("maxOutputTokens を省略したら既定の max_tokens", () => {
    const body = claude.buildClaudeRequest("m", { system: "s", prompt: "p", schema: SCHEMA });
    assert.equal(body.max_tokens, claude.DEFAULT_CLAUDE_MAX_TOKENS);
    assert.equal(body.max_tokens, 16000);
  });

  test("16000 より大きい maxOutputTokens はそのまま", () => {
    const body = claude.buildClaudeRequest("m", { system: "s", prompt: "p", schema: SCHEMA, maxOutputTokens: 20000 });
    assert.equal(body.max_tokens, 20000);
    assert.equal((body.output_config as { effort?: string }).effort, "low");
  });
});

describe("Claude：応答の読み取り", () => {
  test("text ブロックだけを JSON として読む（thinking は除く）", async () => {
    const { fn } = fakeFetch(() => okBody('{"items":[{"title":"決定"}],"note":null}'));
    const provider = claude.createClaudeProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    const result = await provider.generateJson(INPUT);
    assert.deepEqual(result.data, { items: [{ title: "決定" }], note: null });
  });

  test("usage の input_tokens・output_tokens を返す", async () => {
    const { fn } = fakeFetch(() => okBody('{"items":[]}'));
    const provider = claude.createClaudeProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    const result = await provider.generateJson(INPUT);
    assert.deepEqual(result.usage, { inputTokens: 10, outputTokens: 5 });
  });

  test("形に合わない・途中で切れたときも、エラーに usage を付ける（お金はかかっているので記録する）", async () => {
    for (const respond of [() => okBody('{"items":[{"name":"x"}]}'), () => okBody('{"items":[', "max_tokens"), () => okBody("not json")]) {
      const { fn } = fakeFetch(respond);
      const provider = claude.createClaudeProvider("m", { fetch: fn, apiKey: FAKE_KEY });
      await assert.rejects(provider.generateJson(INPUT), (error: unknown) => {
        assert.deepEqual((error as AiProviderError).usage, { inputTokens: 10, outputTokens: 5 });
        return true;
      });
    }
  });

  test("schema に合わない JSON は invalid_output", async () => {
    const { fn } = fakeFetch(() => okBody('{"items":[{"name":"x"}]}'));
    const provider = claude.createClaudeProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    await expectError(provider.generateJson(INPUT), "invalid_output", false);
  });

  test("断られた（stop_reason: refusal）は invalid_output", async () => {
    const { fn } = fakeFetch(() => okBody("", "refusal"));
    const provider = claude.createClaudeProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    await expectError(provider.generateJson(INPUT), "invalid_output", false);
  });

  test("max_tokens で切れたら invalid_output", async () => {
    const { fn } = fakeFetch(() => okBody('{"items":[', "max_tokens"));
    const provider = claude.createClaudeProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    await expectError(provider.generateJson(INPUT), "invalid_output", false);
  });

  test("text が無ければ invalid_output", async () => {
    const { fn } = fakeFetch(() => Response.json({ content: [], stop_reason: "end_turn" }));
    const provider = claude.createClaudeProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    await expectError(provider.generateJson(INPUT), "invalid_output", false);
  });
});

describe("Claude：エラーの分類", () => {
  test("キーが無ければ missing_key（fetch は呼ばない）", async () => {
    const saved = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    try {
      const { fn, calls } = fakeFetch(() => okBody("{}"));
      const provider = claude.createClaudeProvider("m", { fetch: fn });
      await expectError(provider.generateJson(INPUT), "missing_key", false);
      assert.equal(calls.length, 0);
    } finally {
      if (saved !== undefined) process.env.ANTHROPIC_API_KEY = saved;
    }
  });

  test("429 は retryable な rate_limited。SDK は再試行しない（fetch は 1 回だけ）", async () => {
    const { fn, calls } = fakeFetch(() =>
      Response.json({ type: "error", error: { type: "rate_limit_error", message: "x" } }, { status: 429 }),
    );
    const provider = claude.createClaudeProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    await expectError(provider.generateJson(INPUT), "rate_limited", true);
    assert.equal(calls.length, 1, "maxRetries: 0（見えない再試行でお金を使わない）");
  });

  for (const status of [500, 504, 529]) {
    test(`${status} は retryable な unavailable（再試行しない）`, async () => {
      const { fn, calls } = fakeFetch(() => Response.json({ type: "error", error: { type: "api_error" } }, { status }));
      const provider = claude.createClaudeProvider("m", { fetch: fn, apiKey: FAKE_KEY });
      await expectError(provider.generateJson(INPUT), "unavailable", true);
      assert.equal(calls.length, 1);
    });
  }

  // クレジット切れ・支払いの問題・組織の支出の上限は、SDK の型（PaymentRequiredError・EnforcedSpendLimitReachedError など）で見分ける
  test("402（billing_error）は retryable でない credit_exhausted", async () => {
    const { fn } = fakeFetch(() =>
      Response.json({ type: "error", error: { type: "billing_error", message: "x" } }, { status: 402 }),
    );
    const provider = claude.createClaudeProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    await expectError(provider.generateJson(INPUT), "credit_exhausted", false);
  });

  test("支出の上限の 429（enforced_spend_limit_reached）は rate_limited ではなく credit_exhausted", async () => {
    const { fn, calls } = fakeFetch(() =>
      Response.json(
        {
          type: "error",
          error: { type: "rate_limit_error", message: "x", details: { error_code: "enforced_spend_limit_reached" } },
        },
        { status: 429 },
      ),
    );
    const provider = claude.createClaudeProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    await expectError(provider.generateJson(INPUT), "credit_exhausted", false);
    assert.equal(calls.length, 1);
  });

  test("ステータスが 402 以外でも type が billing_error なら credit_exhausted", async () => {
    const { fn } = fakeFetch(() =>
      Response.json({ type: "error", error: { type: "billing_error", message: "x" } }, { status: 400 }),
    );
    const provider = claude.createClaudeProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    await expectError(provider.generateJson(INPUT), "credit_exhausted", false);
  });

  for (const status of [400, 401, 403, 404]) {
    test(`${status} は retryable でない`, async () => {
      const { fn } = fakeFetch(() => Response.json({ type: "error", error: { type: "x" } }, { status }));
      const provider = claude.createClaudeProvider("m", { fetch: fn, apiKey: FAKE_KEY });
      await expectError(provider.generateJson(INPUT), "unknown", false);
    });
  }

  test("タイムアウトは retryable な unavailable", async () => {
    const { fn } = fakeFetch(
      ({ init }) =>
        new Promise<Response>((_, reject) => {
          init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
    );
    const provider = claude.createClaudeProvider("m", { fetch: fn, apiKey: FAKE_KEY, timeoutMs: 20 });
    await expectError(provider.generateJson(INPUT), "unavailable", true);
  });

  test("200 でも本文が JSON でなければ retryable な unavailable", async () => {
    const { fn } = fakeFetch(() => new Response("<html>gateway</html>", { status: 200 }));
    const provider = claude.createClaudeProvider("m", { fetch: fn, apiKey: FAKE_KEY });
    await expectError(provider.generateJson(INPUT), "unavailable", true);
  });
});
