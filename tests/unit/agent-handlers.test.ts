// AI セッションから書き込む口（lib/agent/handlers.ts・lib/agent/token.ts）の単体テスト。
// Supabase は偽物（rpc の呼び出しを記録し、決めた応答を返す）。データベースの確かめは
// supabase/tests/database/agent_tokens.test.sql（pgTAP）で行う。

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { afterEach, before, beforeEach, describe, test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type * as HandlersModule from "@/lib/agent/handlers";
import type * as TokenModule from "@/lib/agent/token";
import type { Database } from "@/lib/types/database";

// "server-only" は Next.js の外で読むと例外を投げるので、テストの中だけ空のモジュールに差し替える
const nodeRequire = createRequire(__filename);
const serverOnlyPath = nodeRequire.resolve("server-only");
nodeRequire.cache[serverOnlyPath] = { id: serverOnlyPath, filename: serverOnlyPath, loaded: true, exports: {} } as NodeJS.Module;

let handlers: typeof HandlersModule;
let token: typeof TokenModule;
before(async () => {
  handlers = await import("@/lib/agent/handlers");
  token = await import("@/lib/agent/token");
});

const TOKEN = `bca_${"0123456789abcdef".repeat(4)}`;
const BRANCH_ID = "c1c1c1c1-0000-4000-8000-000000000001";
const ITEM_ID = "b1b1b1b1-0000-4000-8000-000000000001";

type RpcCall = { name: string; args: Record<string, unknown> };
type RpcResult = { data: unknown; error: { message: string; details?: string | null; code?: string } | null };

function fakeSupabase(result: RpcResult | ((call: RpcCall) => RpcResult)) {
  const calls: RpcCall[] = [];
  const client = {
    rpc(name: string, args: Record<string, unknown>) {
      const call = { name, args };
      calls.push(call);
      return Promise.resolve(typeof result === "function" ? result(call) : result);
    },
  };
  return { supabase: client as unknown as SupabaseClient<Database>, calls };
}

function req(method: string, body?: unknown, auth: string | null = `Bearer ${TOKEN}`): Request {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (auth !== null) headers.authorization = auth;
  return new Request("http://localhost/api/agent/x", {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}

// console.error に出たものを集める（トークンの値が出ていないかを見る）
let logged: string[] = [];
const originalError = console.error;
beforeEach(() => {
  logged = [];
  console.error = (...args: unknown[]) => {
    logged.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
  };
});
afterEach(() => {
  console.error = originalError;
});

describe("トークンの形とハッシュ", () => {
  test("sha256 の 16 進（データベースの encode(sha256(convert_to(.., 'UTF8')), 'hex') と同じ）", () => {
    assert.equal(token.hashAgentToken("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    assert.match(token.hashAgentToken(TOKEN), /^[0-9a-f]{64}$/);
  });

  test("Bearer の形だけを受け付ける", () => {
    assert.equal(token.readBearerToken(`Bearer ${TOKEN}`), TOKEN);
    assert.equal(token.readBearerToken(`bearer ${TOKEN}`), TOKEN);
    assert.equal(token.readBearerToken(null), null);
    assert.equal(token.readBearerToken(TOKEN), null);
    assert.equal(token.readBearerToken("Bearer bca_short"), null);
    assert.equal(token.readBearerToken(`Bearer ${TOKEN.toUpperCase()}`), null);
    assert.equal(token.readBearerToken(`Bearer ${TOKEN} extra`), null);
  });
});

describe("回数の上限の環境変数", () => {
  test("空・正しくない値は 200、0 は閉じる、1000 で頭打ち", () => {
    assert.equal(handlers.readAgentDailyLimit(undefined), 200);
    assert.equal(handlers.readAgentDailyLimit(""), 200);
    assert.equal(handlers.readAgentDailyLimit("-1"), 200);
    assert.equal(handlers.readAgentDailyLimit("1.5"), 200);
    assert.equal(handlers.readAgentDailyLimit("abc"), 200);
    assert.equal(handlers.readAgentDailyLimit("0"), 0);
    assert.equal(handlers.readAgentDailyLimit(" 50 "), 50);
    assert.equal(handlers.readAgentDailyLimit("99999"), 1000);
  });
});

describe("GET /api/agent/context", () => {
  test("トークンが無ければ 401（RPC は呼ばない）", async () => {
    const { supabase, calls } = fakeSupabase({ data: {}, error: null });
    const res = await handlers.handleAgentContext(req("GET", undefined, null), { supabase, dailyLimit: 10 });
    assert.equal(res.status, 401);
    assert.match((await res.json()).error, /Bearer/);
    assert.equal(calls.length, 0);
  });

  test("形の違うトークンも 401（RPC は呼ばない）", async () => {
    const { supabase, calls } = fakeSupabase({ data: {}, error: null });
    const res = await handlers.handleAgentContext(req("GET", undefined, "Bearer xyz"), { supabase, dailyLimit: 10 });
    assert.equal(res.status, 401);
    assert.equal(calls.length, 0);
  });

  test("ハッシュと上限を RPC に渡し、トークンの値そのものは渡さない", async () => {
    const context = { project: { id: "p", name: "P" }, token: { id: "t", name: "T" }, main_items: [], branches: [] };
    const { supabase, calls } = fakeSupabase({ data: context, error: null });
    const res = await handlers.handleAgentContext(req("GET"), { supabase, dailyLimit: 10 });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.deepEqual(await res.json(), context);
    assert.deepEqual(calls, [
      { name: "agent_get_context", args: { p_token_hash: token.hashAgentToken(TOKEN), p_limit: 10 } },
    ]);
    assert.ok(!JSON.stringify(calls).includes(TOKEN));
  });

  test("上限 0 なら 503（RPC は呼ばない）", async () => {
    const { supabase, calls } = fakeSupabase({ data: {}, error: null });
    const res = await handlers.handleAgentContext(req("GET"), { supabase, dailyLimit: 0 });
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error, handlers.AGENT_DISABLED_MESSAGE);
    assert.equal(calls.length, 0);
  });

  test("上限は 1000 で頭打ちにして渡す", async () => {
    const { supabase, calls } = fakeSupabase({ data: {}, error: null });
    await handlers.handleAgentContext(req("GET"), { supabase, dailyLimit: 5000 });
    assert.equal(calls[0].args.p_limit, 1000);
  });
});

describe("RPC のエラーを日本語にする", () => {
  const cases: [string, string | null, number, RegExp][] = [
    ["invalid_token", null, 401, /トークンが正しくありません/],
    ["token_revoked", null, 401, /取り消されています/],
    ["token_inactive", null, 403, /メンバーではない/],
    ["rate_limited", "200", 429, /上限（200 回）/],
    ["not_found", null, 404, /このトークンのプロジェクト/],
    ["branch_closed", null, 409, /反映ずみ・終わった/],
    ["merge_request_open", null, 409, /確かめ待ち/],
    ["target_not_in_project", "2", 400, /^2 番目の項目：/],
    ["source_not_in_branch", "3", 400, /^3 番目の項目：.*この話し合い/],
    ["invalid_item", "1", 400, /^1 番目の項目：形が正しくありません/],
    ["permission denied for function merge_merge_request", null, 500, /書き込めませんでした/],
  ];
  for (const [code, details, status, message] of cases) {
    test(`${code} → ${status}`, async () => {
      const { supabase } = fakeSupabase({ data: null, error: { message: code, details, code: "XX000" } });
      const res = await handlers.handleAgentPostMessage(req("POST", { branchId: BRANCH_ID, body: "こんにちは" }), {
        supabase,
        dailyLimit: 10,
      });
      assert.equal(res.status, status);
      assert.match((await res.json()).error, message);
    });
  }

  test("予期しないエラーのログにトークンの値もハッシュも出さない", async () => {
    const { supabase } = fakeSupabase({ data: null, error: { message: "something broke", code: "XX000" } });
    const res = await handlers.handleAgentContext(req("GET"), { supabase, dailyLimit: 10 });
    assert.equal(res.status, 500);
    assert.ok(logged.length > 0);
    const all = logged.join("\n");
    assert.ok(!all.includes(TOKEN));
    assert.ok(!all.includes(token.hashAgentToken(TOKEN)));
  });
});

describe("POST /api/agent/branches", () => {
  test("題名・親・最初のメッセージを渡して 201", async () => {
    const { supabase, calls } = fakeSupabase({ data: { branch_id: BRANCH_ID, message_id: null }, error: null });
    const res = await handlers.handleAgentCreateBranch(
      req("POST", { title: "料金の相談", parentMainItemId: ITEM_ID, body: "最初の発言" }),
      { supabase, dailyLimit: 10 },
    );
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), { branch_id: BRANCH_ID, message_id: null });
    assert.deepEqual(calls[0], {
      name: "agent_create_branch",
      args: {
        p_token_hash: token.hashAgentToken(TOKEN),
        p_limit: 10,
        p_title: "料金の相談",
        p_parent_main_item_id: ITEM_ID,
        p_body: "最初の発言",
      },
    });
  });

  test("親・本文が無ければ、その引数は渡さない", async () => {
    const { supabase, calls } = fakeSupabase({ data: { branch_id: BRANCH_ID, message_id: null }, error: null });
    await handlers.handleAgentCreateBranch(req("POST", { title: "題名だけ" }), { supabase, dailyLimit: 10 });
    assert.deepEqual(Object.keys(calls[0].args).sort(), ["p_limit", "p_title", "p_token_hash"]);
  });

  test("JSON でなければ 400、題名が無ければ 400、親が uuid でなければ 400", async () => {
    const { supabase, calls } = fakeSupabase({ data: {}, error: null });
    const deps = { supabase, dailyLimit: 10 };
    assert.equal((await handlers.handleAgentCreateBranch(req("POST", "{壊れた"), deps)).status, 400);
    assert.equal((await handlers.handleAgentCreateBranch(req("POST", "[1]"), deps)).status, 400);
    assert.equal((await handlers.handleAgentCreateBranch(req("POST", {}), deps)).status, 400);
    assert.equal((await handlers.handleAgentCreateBranch(req("POST", { title: 1 }), deps)).status, 400);
    assert.equal(
      (await handlers.handleAgentCreateBranch(req("POST", { title: "t", parentMainItemId: "x" }), deps)).status,
      400,
    );
    assert.equal(calls.length, 0);
  });

  test("本文が大きすぎれば 413", async () => {
    const { supabase, calls } = fakeSupabase({ data: {}, error: null });
    const res = await handlers.handleAgentCreateBranch(req("POST", { title: "t", body: "あ".repeat(600_000) }), {
      supabase,
      dailyLimit: 10,
    });
    assert.equal(res.status, 413);
    assert.equal(calls.length, 0);
  });
});

describe("POST /api/agent/messages", () => {
  test("branchId と本文を渡して 201", async () => {
    const { supabase, calls } = fakeSupabase({ data: { message_id: "m", created_at: "2026-11-28T00:00:00Z" }, error: null });
    const res = await handlers.handleAgentPostMessage(req("POST", { branchId: BRANCH_ID, body: "見積もりは済んだ" }), {
      supabase,
      dailyLimit: 10,
    });
    assert.equal(res.status, 201);
    assert.deepEqual(calls[0].args, {
      p_token_hash: token.hashAgentToken(TOKEN),
      p_limit: 10,
      p_branch_id: BRANCH_ID,
      p_body: "見積もりは済んだ",
    });
  });

  test("branchId が無い・本文が無いと 400", async () => {
    const { supabase, calls } = fakeSupabase({ data: {}, error: null });
    const deps = { supabase, dailyLimit: 10 };
    assert.equal((await handlers.handleAgentPostMessage(req("POST", { body: "x" }), deps)).status, 400);
    assert.equal((await handlers.handleAgentPostMessage(req("POST", { branchId: BRANCH_ID }), deps)).status, 400);
    assert.equal(calls.length, 0);
  });

  test("トークンが無いときは本文を読む前に 401", async () => {
    const { supabase } = fakeSupabase({ data: {}, error: null });
    const res = await handlers.handleAgentPostMessage(req("POST", "{壊れた", null), { supabase, dailyLimit: 10 });
    assert.equal(res.status, 401);
  });
});

describe("POST /api/agent/merge-drafts", () => {
  test("items をそのまま RPC に渡す", async () => {
    const items = [
      { op: "add", kind: "decision", title: "月額 1000 円にする", source_message_ids: [] },
      { op: "close", target_main_item_id: ITEM_ID },
    ];
    const result = { merge_request_id: "r", status: "draft", added: 2, duplicates: 0 };
    const { supabase, calls } = fakeSupabase({ data: result, error: null });
    const res = await handlers.handleAgentAddDraftItems(req("POST", { branchId: BRANCH_ID, items }), {
      supabase,
      dailyLimit: 10,
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), result);
    assert.equal(calls[0].name, "agent_add_draft_items");
    assert.deepEqual(calls[0].args.p_items, items);
  });

  test("items が配列でなければ 400（RPC は呼ばない）", async () => {
    const { supabase, calls } = fakeSupabase({ data: {}, error: null });
    const res = await handlers.handleAgentAddDraftItems(req("POST", { branchId: BRANCH_ID, items: {} }), {
      supabase,
      dailyLimit: 10,
    });
    assert.equal(res.status, 400);
    assert.equal(calls.length, 0);
  });

  test("RPC の戻り値が壊れていたら 500", async () => {
    const { supabase } = fakeSupabase({ data: null, error: null });
    const res = await handlers.handleAgentAddDraftItems(req("POST", { branchId: BRANCH_ID, items: [] }), {
      supabase,
      dailyLimit: 10,
    });
    assert.equal(res.status, 500);
  });
});
