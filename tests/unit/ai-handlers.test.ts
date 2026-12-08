// AI の Route Handler の中身（lib/ai/handlers.ts）の単体テスト。
// Supabase は偽物（RLS で見える行だけを持たせた表）、AI の呼び出しも偽物。実際の API は呼ばない。

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, describe, test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type * as AiModule from "@/lib/ai";
import type * as HandlersModule from "@/lib/ai/handlers";
import type { GenerateJsonInput } from "@/lib/ai/types";
import type { Database } from "@/lib/types/database";

// "server-only" は Next.js の外で読むと例外を投げるので、テストの中だけ空のモジュールに差し替える
const nodeRequire = createRequire(__filename);
const serverOnlyPath = nodeRequire.resolve("server-only");
nodeRequire.cache[serverOnlyPath] = { id: serverOnlyPath, filename: serverOnlyPath, loaded: true, exports: {} } as NodeJS.Module;

let handlers: typeof HandlersModule;
let AiProviderError: typeof AiModule.AiProviderError;
before(async () => {
  handlers = await import("@/lib/ai/handlers");
  AiProviderError = (await import("@/lib/ai/types")).AiProviderError;
});

// ---------------------------------------------------------------
// 偽の Supabase（select / eq / in / order / limit / maybeSingle だけ）
// ---------------------------------------------------------------
type Row = Record<string, unknown>;

class FakeQuery implements PromiseLike<{ data: Row[]; error: null }> {
  private filters: ((row: Row) => boolean)[] = [];
  private orders: { column: string; ascending: boolean }[] = [];
  private max: number | undefined;
  private headCount = false;
  constructor(
    private rows: Row[],
    private clock: () => Date = () => new Date(),
  ) {}
  select(_columns?: string, options?: { count?: string; head?: boolean }) {
    if (options?.head) this.headCount = true;
    return this;
  }
  /** 入れた行は同じ表に残る（ai_usage の回数を数えるため） */
  insert(row: Row) {
    this.rows.push({ id: `row-${this.rows.length + 1}`, created_at: this.clock().toISOString(), ...row });
    return Promise.resolve({ data: null, error: null });
  }
  eq(column: string, value: unknown) {
    this.filters.push((row) => row[column] === value);
    return this;
  }
  gte(column: string, value: unknown) {
    this.filters.push((row) => String(row[column]) >= String(value));
    return this;
  }
  in(column: string, values: unknown[]) {
    this.filters.push((row) => values.includes(row[column]));
    return this;
  }
  order(column: string, options?: { ascending?: boolean }) {
    this.orders.push({ column, ascending: options?.ascending ?? true });
    return this;
  }
  limit(n: number) {
    this.max = n;
    return this;
  }
  private run(): Row[] {
    let rows = this.rows.filter((row) => this.filters.every((f) => f(row)));
    rows = [...rows].sort((a, b) => {
      for (const { column, ascending } of this.orders) {
        const x = String(a[column]);
        const y = String(b[column]);
        if (x !== y) return (x < y ? -1 : 1) * (ascending ? 1 : -1);
      }
      return 0;
    });
    return this.max === undefined ? rows : rows.slice(0, this.max);
  }
  maybeSingle() {
    return Promise.resolve({ data: this.run()[0] ?? null, error: null });
  }
  then<A = { data: Row[]; error: null }, B = never>(
    onfulfilled?: ((value: { data: Row[]; error: null }) => A | PromiseLike<A>) | null,
    onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    const rows = this.run();
    const result = this.headCount
      ? ({ data: null, count: rows.length, error: null } as unknown as { data: Row[]; error: null })
      : { data: rows, error: null as null };
    return Promise.resolve(result).then(onfulfilled, onrejected);
  }
}

/**
 * 偽の RPC reserve_ai_usage（DB の関数と同じ決まり：日本時間の今日の自分の記録を数え、上限内なら 1 行入れる）。
 * 本物は advisory lock で順番に並ぶ。偽物は 1 回の呼び出しの中で数える・入れるを続けて行うので、同じく割り込まれない
 */
function fakeReserve(usage: Row[], clock: () => Date, args: Record<string, unknown>) {
  const since = handlers.startOfJstDay(clock());
  const used = usage.filter((u) => u.user_id === USER_A && String(u.created_at) >= since).length;
  const limit = Number(args.p_limit);
  if (used >= limit) return { allowed: false, used, limit };
  const id = `row-${usage.length + 1}`;
  usage.push({
    id,
    user_id: USER_A,
    project_id: args.p_project_id,
    kind: args.p_kind,
    provider: args.p_provider ?? null,
    created_at: clock().toISOString(),
  });
  return { allowed: true, used: used + 1, limit, id };
}

/** 偽の RPC ai_cost_today（日本時間の今日の全員の cost_usd の合計） */
function fakeCostToday(usage: Row[], clock: () => Date) {
  const since = handlers.startOfJstDay(clock());
  return usage
    .filter((u) => String(u.created_at) >= since)
    .reduce((sum, u) => sum + (typeof u.cost_usd === "number" ? u.cost_usd : 0), 0);
}

/** 偽の RPC claude_cost_since（p_since から後ろの全員の Claude の分の cost_usd の合計。provider の無い行は model で見る） */
function fakeClaudeCostSince(usage: Row[], args: Record<string, unknown>) {
  const since = String(args.p_since);
  return usage
    .filter((u) => String(u.created_at) >= since)
    .filter((u) => u.provider === "claude" || ((u.provider ?? null) === null && String(u.model ?? "").startsWith("claude")))
    .reduce((sum, u) => sum + (typeof u.cost_usd === "number" ? u.cost_usd : 0), 0);
}

/** 偽の RPC record_ai_cost（自分の行に 1 回だけ書ける） */
function fakeRecordCost(usage: Row[], args: Record<string, unknown>) {
  const row = usage.find((u) => u.id === args.p_usage_id && u.user_id === USER_A);
  if (!row) return { data: null, error: { code: "P0002", message: "not_found" } };
  if (row.cost_usd !== undefined && row.cost_usd !== null) return { data: null, error: { code: "23505", message: "already_recorded" } };
  Object.assign(row, {
    model: args.p_model,
    input_tokens: args.p_input_tokens,
    output_tokens: args.p_output_tokens,
    cost_usd: args.p_cost_usd,
  });
  return { data: { recorded: true, cost_usd: args.p_cost_usd }, error: null };
}

/** ai_usage はこの偽物ごとに空から始まる（usage を渡せば、その配列に記録が残る） */
function fakeSupabase(
  tables: Record<string, Row[]>,
  loggedIn = true,
  usage: Row[] = [],
  clock: () => Date = () => new Date(),
) {
  return {
    auth: {
      getUser: async () => ({ data: { user: loggedIn ? { id: USER_A } : null }, error: null }),
    },
    from: (table: string) => new FakeQuery(table === "ai_usage" ? usage : (tables[table] ?? []), clock),
    rpc: async (name: string, args: Record<string, unknown>) => {
      if (name === "reserve_ai_usage") return { data: fakeReserve(usage, clock, args), error: null };
      if (name === "ai_cost_today") return { data: fakeCostToday(usage, clock), error: null };
      if (name === "record_ai_cost") return fakeRecordCost(usage, args);
      if (name === "claude_cost_since") return { data: fakeClaudeCostSince(usage, args), error: null };
      return { data: null, error: { message: `想定外の RPC: ${name}` } };
    },
  } as unknown as SupabaseClient<Database>;
}

// ---------------------------------------------------------------
// データ（RLS で見える行だけ。BRANCH_HIDDEN は見えないので入れない）
// ---------------------------------------------------------------
const USER_A = "a0000000-0000-4000-8000-000000000001";
const USER_B = "b0000000-0000-4000-8000-000000000002";
const PROJECT = "c0000000-0000-4000-8000-000000000003";
const OTHER_PROJECT = "c0000000-0000-4000-8000-000000000004";
const BRANCH = "d0000000-0000-4000-8000-000000000005";
const BRANCH_EMPTY = "d0000000-0000-4000-8000-000000000006";
const BRANCH_HIDDEN = "d0000000-0000-4000-8000-000000000007";
const ITEM_OPEN = "e0000000-0000-4000-8000-000000000008";
const ITEM_DONE = "e0000000-0000-4000-8000-000000000009";
const ITEM_OTHER = "e0000000-0000-4000-8000-00000000000a";
const MSG1 = "f0000000-0000-4000-8000-00000000000b";
const MSG2 = "f0000000-0000-4000-8000-00000000000c";
const MSG3 = "f0000000-0000-4000-8000-00000000000d";
const MSG_ELSEWHERE = "f0000000-0000-4000-8000-00000000000e";

const tables: Record<string, Row[]> = {
  branches: [
    { id: BRANCH, project_id: PROJECT, title: "見積もりの相談" },
    { id: BRANCH_EMPTY, project_id: PROJECT, title: "空のブランチ" },
  ],
  main_items: [
    { id: ITEM_OPEN, project_id: PROJECT, kind: "task", title: "見積もりを作る", body: "", status: "open", created_at: "2026-11-01" },
    { id: ITEM_DONE, project_id: PROJECT, kind: "task", title: "終わった項目", body: "", status: "done", created_at: "2026-11-02" },
    { id: ITEM_OTHER, project_id: OTHER_PROJECT, kind: "task", title: "よその項目", body: "", status: "open", created_at: "2026-11-03" },
  ],
  messages: [
    { id: MSG1, branch_id: BRANCH, user_id: USER_A, body: "議事録：見積もりは金曜まで", created_at: "2026-11-10T00:00:01Z" },
    { id: MSG2, branch_id: BRANCH, user_id: USER_B, body: "了解、それで決定", created_at: "2026-11-10T00:00:02Z" },
    { id: MSG3, branch_id: BRANCH, user_id: USER_A, body: "見積もりの項目は閉じます", created_at: "2026-11-10T00:00:03Z" },
    { id: MSG_ELSEWHERE, branch_id: BRANCH_EMPTY + "x", user_id: USER_A, body: "別のブランチ", created_at: "2026-11-10T00:00:04Z" },
  ],
  profiles: [
    { id: USER_A, display_name: "田中" },
    { id: USER_B, display_name: "佐藤" },
  ],
};

function post(body: unknown): Request {
  return new Request("http://localhost/api/ai/merge-draft", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function fakeGenerate(data: unknown, record: GenerateJsonInput[] = []) {
  return (async (input: GenerateJsonInput) => {
    record.push(input);
    return { data, provider: "gemini", model: "gemini-3.5-flash-lite", usage: null };
  }) as unknown as typeof AiModule.generateJson;
}

/** 本物の generateJson と同じく、呼び終わったら afterCall に usage を知らせる偽物（Claude が答えた形） */
function generateWithUsage(data: unknown, usage: AiModule.AiUsage | null, model = "claude-haiku-5-5") {
  return (async (_input: GenerateJsonInput, options?: AiModule.GenerateOptions) => {
    await options?.afterCall?.({ provider: "claude", model, usage });
    return { data, provider: "claude", model, usage };
  }) as unknown as typeof AiModule.generateJson;
}

function failingGenerate(error: unknown) {
  return (async () => {
    throw error;
  }) as unknown as typeof AiModule.generateJson;
}

async function readError(res: Response, status: number) {
  assert.equal(res.status, status);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  const body = (await res.json()) as { error: string };
  assert.equal(typeof body.error, "string");
  assert.match(body.error, /[ぁ-んァ-ヶ一-龠]/, "エラーは日本語");
  return body.error;
}

describe("merge-draft：エラー", () => {
  test("未ログインは 401（AI は呼ばない）", async () => {
    const calls: GenerateJsonInput[] = [];
    const res = await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
      supabase: fakeSupabase(tables, false),
      generate: fakeGenerate({ items: [] }, calls),
    });
    await readError(res, 401);
    assert.equal(calls.length, 0);
  });

  test("本文が JSON でない・branchId が変なら 400", async () => {
    const deps = { supabase: fakeSupabase(tables), generate: fakeGenerate({ items: [] }) };
    await readError(await handlers.handleMergeDraft(post("{"), deps), 400);
    await readError(await handlers.handleMergeDraft(post({}), deps), 400);
    await readError(await handlers.handleMergeDraft(post({ branchId: "x' or 1=1" }), deps), 400);
  });

  test("読めないブランチ（RLS で見えない）は 404", async () => {
    const res = await handlers.handleMergeDraft(post({ branchId: BRANCH_HIDDEN }), {
      supabase: fakeSupabase(tables),
      generate: fakeGenerate({ items: [] }),
    });
    await readError(res, 404);
  });

  test("メッセージが無ければ 400", async () => {
    const res = await handlers.handleMergeDraft(post({ branchId: BRANCH_EMPTY }), {
      supabase: fakeSupabase(tables),
      generate: fakeGenerate({ items: [] }),
    });
    await readError(res, 400);
  });

  test("キー未設定は 503（キーの値も「API キー」という言葉も出さない）", async () => {
    const res = await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
      supabase: fakeSupabase(tables),
      generate: failingGenerate(new AiProviderError("Gemini の API キーが設定されていません。", "gemini", false, "missing_key")),
    });
    const message = await readError(res, 503);
    assert.ok(message.includes("AI の設定がまだ済んでいません"));
    assert.ok(!message.includes("キー"));
  });

  for (const code of ["unavailable", "invalid_output"] as const) {
    test(`AI のエラー（${code}）は 503`, async () => {
      const res = await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
        supabase: fakeSupabase(tables),
        generate: failingGenerate(new AiProviderError("x", "gemini", code !== "invalid_output", code)),
      });
      await readError(res, 503);
    });
  }

  // Gemini の 429 は無料枠の上限なので 429 と専用の言葉（tests/unit/ai-free-tier.test.ts）。Claude の 429 は今までどおり 503
  test("Claude のレート制限（rate_limited）は 503", async () => {
    const res = await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
      supabase: fakeSupabase(tables),
      generate: failingGenerate(new AiProviderError("x", "claude", true, "rate_limited")),
    });
    await readError(res, 503);
  });

  test("予期しないエラーは 500（中身は出さない）", async () => {
    const res = await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
      supabase: fakeSupabase(tables),
      generate: failingGenerate(new Error("secret-detail")),
    });
    const message = await readError(res, 500);
    assert.ok(!message.includes("secret-detail"));
  });
});

describe("merge-draft：成功", () => {
  test("読んだ項目・メッセージの id だけが通る", async () => {
    const calls: GenerateJsonInput[] = [];
    const aiOutput = {
      items: [
        { op: "add", kind: "decision", title: "見積もりは金曜まで", source_message_ids: ["m1", "m2", MSG_ELSEWHERE] },
        { op: "close", target_main_item_id: "i1", source_message_ids: ["m3"] },
        { op: "close", target_main_item_id: ITEM_DONE, source_message_ids: ["m3"] },
        { op: "update", target_main_item_id: ITEM_OTHER, title: "よそを書き換え", source_message_ids: [] },
      ],
    };
    const res = await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
      supabase: fakeSupabase(tables),
      generate: fakeGenerate(aiOutput, calls),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, {
      items: [
        { op: "add", kind: "decision", title: "見積もりは金曜まで", source_message_ids: [MSG1, MSG2] },
        { op: "close", target_main_item_id: ITEM_OPEN, source_message_ids: [MSG3] },
      ],
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
    });

    // プロンプト：同じプロジェクトの open な項目だけ、会話は古い順で表示名つき、日本語の指示
    assert.equal(calls.length, 1);
    const { prompt, system } = calls[0];
    assert.ok(prompt.includes("[i1] (やること) 見積もりを作る"));
    assert.ok(!prompt.includes("終わった項目"));
    assert.ok(!prompt.includes("よその項目"));
    assert.ok(prompt.indexOf("[m1] 田中: 議事録") < prompt.indexOf("[m2] 佐藤: 了解"));
    assert.ok(!prompt.includes("別のブランチ"));
    assert.ok(system.includes("main"));
    assert.match(system, /決定事項/);
  });
});

describe("meeting-candidates", () => {
  test("論点と候補を返す（id の検査つき）", async () => {
    const calls: GenerateJsonInput[] = [];
    const aiOutput = {
      topics: ["見積もりの期限", "見積もりの期限", ""],
      candidates: [
        { op: "add", kind: "task", title: "見積もりを金曜までに出す", source_message_ids: ["m1", "m99"] },
        { op: "close", target_main_item_id: "i5", source_message_ids: [] },
      ],
    };
    const res = await handlers.handleMeetingCandidates(post({ branchId: BRANCH }), {
      supabase: fakeSupabase(tables),
      generate: fakeGenerate(aiOutput, calls),
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      topics: ["見積もりの期限"],
      candidates: [{ op: "add", kind: "task", title: "見積もりを金曜までに出す", source_message_ids: [MSG1] }],
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
    });
    assert.ok(calls[0].prompt.includes("## 議事録"));
    assert.ok(calls[0].system.includes("議事録"));
  });

  test("未ログインは 401、読めないブランチは 404", async () => {
    await readError(
      await handlers.handleMeetingCandidates(post({ branchId: BRANCH }), {
        supabase: fakeSupabase(tables, false),
        generate: fakeGenerate({}),
      }),
      401,
    );
    await readError(
      await handlers.handleMeetingCandidates(post({ branchId: BRANCH_HIDDEN }), {
        supabase: fakeSupabase(tables),
        generate: fakeGenerate({}),
      }),
      404,
    );
  });
});

// ---------------------------------------------------------------
// 指摘3：1 人 1 日の回数の上限
// ---------------------------------------------------------------
describe("AI の回数の上限", () => {
  // 最後のレビューの指摘5：0 は「AI を使わせない」になった（前は 0 も既定の 30 にしていた）
  test("AI_DAILY_LIMIT の読み方：0 は使わせない、1 以上の整数はその回数、ほかは 30", () => {
    assert.equal(handlers.readDailyLimit(undefined), 30);
    assert.equal(handlers.readDailyLimit(""), 30);
    assert.equal(handlers.readDailyLimit("5"), 5);
    assert.equal(handlers.readDailyLimit(" 12 "), 12);
    assert.equal(handlers.readDailyLimit("0"), 0);
    assert.equal(handlers.readDailyLimit(" 0 "), 0);
    assert.equal(handlers.readDailyLimit("-3"), 30);
    assert.equal(handlers.readDailyLimit("1.5"), 30);
    assert.equal(handlers.readDailyLimit("abc"), 30);
    assert.equal(handlers.readDailyLimit("99999999999999999999"), 30);
  });

  test("AI_DAILY_LIMIT=0 なら、予約も AI も呼ばずに 503 と日本語のエラー（下書き・議事録の両方）", async () => {
    for (const handle of [handlers.handleMergeDraft, handlers.handleMeetingCandidates]) {
      const usage: Row[] = [];
      const calls: GenerateJsonInput[] = [];
      const supabase = fakeSupabase(tables, true, usage);
      const rpcNames: string[] = [];
      const target = supabase as unknown as { rpc: (n: string, a: Record<string, unknown>) => Promise<unknown> };
      const rpc = target.rpc;
      target.rpc = (name, args) => {
        rpcNames.push(name);
        return rpc(name, args);
      };
      const message = await readError(
        await handle(post({ branchId: BRANCH }), { supabase, generate: fakeGenerate({ items: [] }, calls), dailyLimit: 0 }),
        503,
      );
      assert.equal(message, handlers.AI_DISABLED_MESSAGE);
      assert.match(message, /[ぁ-んァ-ヶ一-龠]/);
      assert.deepEqual(rpcNames, [], "reserve_ai_usage を呼ばない");
      assert.equal(calls.length, 0, "AI を呼ばない");
      assert.equal(usage.length, 0, "回数を記録しない");
    }
  });

  test("環境変数 AI_DAILY_LIMIT=0 でも 503、正しくない値なら既定の 30 回で通る", async () => {
    const saved = process.env.AI_DAILY_LIMIT;
    try {
      process.env.AI_DAILY_LIMIT = "0";
      const usage: Row[] = [];
      await readError(
        await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
          supabase: fakeSupabase(tables, true, usage),
          generate: fakeGenerate({ items: [] }),
        }),
        503,
      );
      assert.equal(usage.length, 0);

      process.env.AI_DAILY_LIMIT = "たくさん";
      const supabase = fakeSupabase(tables, true, []);
      const limits: unknown[] = [];
      const target = supabase as unknown as { rpc: (n: string, a: Record<string, unknown>) => Promise<unknown> };
      const rpc = target.rpc;
      target.rpc = (name, args) => {
        // 回数の予約だけを見る（金額の確かめ ai_cost_today も先に呼ばれる）
        if (name === "reserve_ai_usage") limits.push(args.p_limit);
        return rpc(name, args);
      };
      const res = await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
        supabase,
        generate: fakeGenerate({ items: [] }),
      });
      assert.equal(res.status, 200);
      assert.deepEqual(limits, [30]);
    } finally {
      if (saved === undefined) delete process.env.AI_DAILY_LIMIT;
      else process.env.AI_DAILY_LIMIT = saved;
    }
  });

  test("「今日」は日本時間の 0 時から", () => {
    // 日本時間 11/28 23:59:59 → 11/28 0:00（= UTC 11/27 15:00）
    assert.equal(handlers.startOfJstDay(new Date("2026-11-28T14:59:59Z")), "2026-11-27T15:00:00.000Z");
    // 日本時間 11/29 0:00 → 11/29 0:00（= UTC 11/28 15:00）
    assert.equal(handlers.startOfJstDay(new Date("2026-11-28T15:00:00Z")), "2026-11-28T15:00:00.000Z");
    // 日本時間 11/29 8:59（UTC では 11/28 23:59）→ 11/29 0:00
    assert.equal(handlers.startOfJstDay(new Date("2026-11-28T23:59:00Z")), "2026-11-28T15:00:00.000Z");
  });

  test("上限を超えると 429（AI は呼ばず、記録も増えない）", async () => {
    const usage: Row[] = [];
    const calls: GenerateJsonInput[] = [];
    const deps = {
      supabase: fakeSupabase(tables, true, usage),
      generate: fakeGenerate({ items: [] }, calls),
      dailyLimit: 2,
    };
    assert.equal((await handlers.handleMergeDraft(post({ branchId: BRANCH }), deps)).status, 200);
    assert.equal((await handlers.handleMeetingCandidates(post({ branchId: BRANCH }), deps)).status, 200);
    const message = await readError(await handlers.handleMergeDraft(post({ branchId: BRANCH }), deps), 429);
    assert.ok(message.includes("2 回"));
    assert.equal(calls.length, 2);
    assert.equal(usage.length, 2);
    assert.deepEqual(
      usage.map((u) => [u.user_id, u.project_id, u.kind]),
      [
        [USER_A, PROJECT, "merge_draft"],
        [USER_A, PROJECT, "meeting_candidates"],
      ],
    );
  });

  test("AI_DEMO_DAILY_LIMIT の読み方：0 は使わせない、1 以上の整数はその回数、ほかは 5", () => {
    assert.equal(handlers.readDemoDailyLimit(undefined), 5);
    assert.equal(handlers.readDemoDailyLimit(""), 5);
    assert.equal(handlers.readDemoDailyLimit("3"), 3);
    assert.equal(handlers.readDemoDailyLimit("0"), 0);
    assert.equal(handlers.readDemoDailyLimit("-1"), 5);
    assert.equal(handlers.readDemoDailyLimit("abc"), 5);
  });

  test("デモ（匿名ログイン）の人はデモの上限で止まり、AI 以外は使えると日本語で伝える", async () => {
    const usage: Row[] = [];
    const calls: GenerateJsonInput[] = [];
    const supabase = fakeSupabase(tables, true, usage);
    (supabase as unknown as { auth: { getUser: () => Promise<unknown> } }).auth.getUser = async () => ({
      data: { user: { id: USER_A, is_anonymous: true } },
      error: null,
    });
    const deps = { supabase, generate: fakeGenerate({ items: [] }, calls), dailyLimit: 30, demoDailyLimit: 2 };
    assert.equal((await handlers.handleMergeDraft(post({ branchId: BRANCH }), deps)).status, 200);
    assert.equal((await handlers.handleMergeDraft(post({ branchId: BRANCH }), deps)).status, 200);
    const message = await readError(await handlers.handleMergeDraft(post({ branchId: BRANCH }), deps), 429);
    assert.ok(message.includes("デモでは"));
    assert.ok(message.includes("2 回"));
    assert.ok(message.includes("AI 以外"));
    assert.equal(calls.length, 2);
  });

  test("デモの上限が 0 なら、デモの人は AI を使えない（ログインした人の上限は関係ない）", async () => {
    const calls: GenerateJsonInput[] = [];
    const supabase = fakeSupabase(tables, true, []);
    (supabase as unknown as { auth: { getUser: () => Promise<unknown> } }).auth.getUser = async () => ({
      data: { user: { id: USER_A, is_anonymous: true } },
      error: null,
    });
    const res = await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
      supabase,
      generate: fakeGenerate({ items: [] }, calls),
      dailyLimit: 30,
      demoDailyLimit: 0,
    });
    assert.equal(res.status, 503);
    assert.equal(calls.length, 0);
  });

  test("記録は AI を呼ぶ前に入る（AI が失敗しても 1 回と数える）", async () => {
    const usage: Row[] = [];
    const res = await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
      supabase: fakeSupabase(tables, true, usage),
      generate: failingGenerate(new AiProviderError("x", "gemini", true, "unavailable")),
      dailyLimit: 5,
    });
    await readError(res, 503);
    assert.equal(usage.length, 1);
  });

  test("AI を呼ばずに終わる入力の誤り（メッセージが無い）は数えない", async () => {
    const usage: Row[] = [];
    const res = await handlers.handleMergeDraft(post({ branchId: BRANCH_EMPTY }), {
      supabase: fakeSupabase(tables, true, usage),
      generate: fakeGenerate({ items: [] }),
      dailyLimit: 5,
    });
    await readError(res, 400);
    assert.equal(usage.length, 0);
  });

  test("昨日（日本時間）の記録と他人の記録は数えない", async () => {
    const now = new Date("2026-11-28T01:00:00Z"); // 日本時間 11/28 10:00
    const usage: Row[] = [
      { id: "old-1", user_id: USER_A, project_id: PROJECT, kind: "merge_draft", created_at: "2026-11-27T14:59:59.000Z" },
      { id: "other-1", user_id: USER_B, project_id: PROJECT, kind: "merge_draft", created_at: "2026-11-28T00:30:00.000Z" },
    ];
    const res = await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
      supabase: fakeSupabase(tables, true, usage, () => now),
      generate: fakeGenerate({ items: [] }),
      dailyLimit: 1,
    });
    assert.equal(res.status, 200);
    assert.equal(usage.length, 3);
  });

  test("数える・入れるは RPC reserve_ai_usage 1 回で行い、上限を渡す（表へ直接は入れない）", async () => {
    const usage: Row[] = [];
    const supabase = fakeSupabase(tables, true, usage);
    const rpcCalls: { name: string; args: Record<string, unknown> }[] = [];
    const fromTables: string[] = [];
    const original = supabase as unknown as {
      rpc: (n: string, a: Record<string, unknown>) => Promise<unknown>;
      from: (t: string) => unknown;
    };
    const rpc = original.rpc;
    const from = original.from;
    original.rpc = (name, args) => {
      rpcCalls.push({ name, args });
      return rpc(name, args);
    };
    original.from = (table) => {
      fromTables.push(table);
      return from(table);
    };
    const res = await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
      supabase,
      generate: fakeGenerate({ items: [] }),
      dailyLimit: 7,
    });
    assert.equal(res.status, 200);
    // 金額の上限の確かめ（ai_cost_today）が先に 1 回入る。既定の AI は Claude なので、Claude の分だけの今日・今月の合計も見る。
    // 回数の予約は reserve_ai_usage 1 回だけ
    assert.deepEqual(rpcCalls.map((c) => c.name), ["ai_cost_today", "claude_cost_since", "claude_cost_since", "reserve_ai_usage"]);
    const reserve = rpcCalls[3];
    assert.equal(reserve.args.p_project_id, PROJECT);
    assert.equal(reserve.args.p_kind, "merge_draft");
    assert.equal(reserve.args.p_limit, 7);
    assert.ok(!fromTables.includes("ai_usage"), "ai_usage を直接は数えない・入れない");
  });

  test("同時に来ても、上限の最後の 1 回は無駄にならない（2 つとも通る）", async () => {
    const usage: Row[] = [];
    const calls: GenerateJsonInput[] = [];
    const deps = { supabase: fakeSupabase(tables, true, usage), generate: fakeGenerate({ items: [] }, calls), dailyLimit: 2 };
    const results = await Promise.all([
      handlers.handleMergeDraft(post({ branchId: BRANCH }), deps),
      handlers.handleMergeDraft(post({ branchId: BRANCH }), deps),
    ]);
    assert.deepEqual(results.map((r) => r.status), [200, 200]);
    assert.equal(usage.length, 2);
    assert.equal(calls.length, 2);
  });

  // 指摘2：フォールバックで Claude を呼ぶ前にも 1 回分を予約する
  /** 1 つめの AI が失敗し、generateJson が Claude を呼び直す動きをまねる偽物 */
  function fallbackGenerate(data: unknown, claudeCalls: { n: number }) {
    return (async (_input: GenerateJsonInput, options?: AiModule.GenerateOptions) => {
      await options?.beforeFallback?.("claude");
      claudeCalls.n += 1;
      return { data, provider: "claude", model: "claude-sonnet-5-5", usage: null };
    }) as unknown as typeof AiModule.generateJson;
  }

  test("フォールバックで Claude を呼ぶ前に、もう 1 回分を provider つきで予約する", async () => {
    const usage: Row[] = [];
    const claudeCalls = { n: 0 };
    // フォールバックは AI_PROVIDER=gemini のときだけ（既定は claude になった）
    const savedProvider = process.env.AI_PROVIDER;
    process.env.AI_PROVIDER = "gemini";
    const res = await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
      supabase: fakeSupabase(tables, true, usage),
      generate: fallbackGenerate({ items: [] }, claudeCalls),
      dailyLimit: 5,
    });
    if (savedProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = savedProvider;
    assert.equal(res.status, 200);
    assert.equal(claudeCalls.n, 1);
    assert.deepEqual(
      usage.map((u) => [u.kind, u.provider]),
      [
        ["merge_draft", "gemini"],
        ["merge_draft", "claude"],
      ],
    );
  });

  /** AI_PROVIDER を gemini にして fn を流す（予備の Claude は主が Gemini のときだけ） */
  async function asGemini<T>(fn: () => Promise<T>): Promise<T> {
    const saved = process.env.AI_PROVIDER;
    process.env.AI_PROVIDER = "gemini";
    try {
      return await fn();
    } finally {
      if (saved === undefined) delete process.env.AI_PROVIDER;
      else process.env.AI_PROVIDER = saved;
    }
  }

  // 12/3：予備の Claude に切り替わった 1 回は、1 回として数える（前は 2 回分に数えていた）
  test("上限が残り 1 回でも、予備の Claude は呼べる（切り替えは 1 回と数える）", async () => {
    const usage: Row[] = [];
    const claudeCalls = { n: 0 };
    const res = await asGemini(() =>
      handlers.handleMeetingCandidates(post({ branchId: BRANCH }), {
        supabase: fakeSupabase(tables, true, usage),
        generate: fallbackGenerate({ topics: [], candidates: [] }, claudeCalls),
        dailyLimit: 1,
      }),
    );
    assert.equal(res.status, 200);
    assert.equal(claudeCalls.n, 1, "Claude を呼ぶ");
    // 金額を数えるため、行は主と予備の 2 つ残る
    assert.deepEqual(usage.map((u) => u.provider), ["gemini", "claude"]);
  });

  test("切り替えのあった 1 回のあとも、残りの回数は 1 回分だけ減る（上限 2 なら次も使え、3 回目で 429）", async () => {
    const usage: Row[] = [];
    const claudeCalls = { n: 0 };
    const deps = (generate: typeof AiModule.generateJson) => ({ supabase: fakeSupabase(tables, true, usage), generate, dailyLimit: 2 });
    const first = await asGemini(() => handlers.handleMergeDraft(post({ branchId: BRANCH }), deps(fallbackGenerate({ items: [] }, claudeCalls))));
    assert.equal(first.status, 200);
    const calls: GenerateJsonInput[] = [];
    const second = await asGemini(() => handlers.handleMergeDraft(post({ branchId: BRANCH }), deps(fakeGenerate({ items: [] }, calls))));
    assert.equal(second.status, 200, "切り替えの 1 回は 1 回分なので、2 回目も使える");
    const third = await asGemini(() => handlers.handleMergeDraft(post({ branchId: BRANCH }), deps(fakeGenerate({ items: [] }, calls))));
    await readError(third, 429);
    assert.equal(calls.length, 1, "3 回目は AI を呼ばない");
  });

  test("主が Claude のときの Claude の行は、ふつうに 1 回と数える（予備の分として除かない）", async () => {
    const usage: Row[] = [];
    const calls: GenerateJsonInput[] = [];
    const saved = process.env.AI_PROVIDER;
    process.env.AI_PROVIDER = "claude";
    try {
      const deps = { supabase: fakeSupabase(tables, true, usage), generate: fakeGenerate({ items: [] }, calls), dailyLimit: 1 };
      assert.equal((await handlers.handleMergeDraft(post({ branchId: BRANCH }), deps)).status, 200);
      await readError(await handlers.handleMergeDraft(post({ branchId: BRANCH }), deps), 429);
    } finally {
      if (saved === undefined) delete process.env.AI_PROVIDER;
      else process.env.AI_PROVIDER = saved;
    }
    assert.equal(calls.length, 1);
  });

  test("RPC が失敗したら 500（AI は呼ばない）", async () => {
    const supabase = fakeSupabase(tables);
    (supabase as unknown as { rpc: unknown }).rpc = async () => ({ data: null, error: { message: "x" } });
    const calls: GenerateJsonInput[] = [];
    const res = await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
      supabase,
      generate: fakeGenerate({ items: [] }, calls),
      dailyLimit: 5,
    });
    await readError(res, 500);
    assert.equal(calls.length, 0);
  });
});

// ---------------------------------------------------------------
// 全員の合計の 1 日の金額の上限（AI_DAILY_COST_LIMIT_USD）と、呼んだあとの金額の記録
// ---------------------------------------------------------------
describe("AI の金額の上限と記録", () => {
  /** 今日の日付で、すでに使った金額の行（他人の分） */
  function spent(cost: number, at = new Date()): Row {
    return { id: `spent-${cost}`, user_id: USER_B, project_id: PROJECT, kind: "merge_draft", created_at: at.toISOString(), cost_usd: cost };
  }

  /** RPC の名前を順に記録する */
  function spyRpc(supabase: SupabaseClient<Database>) {
    const calls: { name: string; args: Record<string, unknown> }[] = [];
    const target = supabase as unknown as { rpc: (n: string, a: Record<string, unknown>) => Promise<unknown> };
    const rpc = target.rpc;
    target.rpc = (name, args) => {
      calls.push({ name, args });
      return rpc(name, args);
    };
    return calls;
  }

  test("AI_DAILY_COST_LIMIT_USD の読み方：0 は使わせない、0 以上の数はその金額、ほかは 10", async () => {
    const { readDailyCostLimitUsd } = await import("@/lib/ai/config");
    assert.equal(readDailyCostLimitUsd(undefined), 10);
    assert.equal(readDailyCostLimitUsd(""), 10);
    assert.equal(readDailyCostLimitUsd("3"), 3);
    assert.equal(readDailyCostLimitUsd(" 2.5 "), 2.5);
    assert.equal(readDailyCostLimitUsd("0"), 0);
    assert.equal(readDailyCostLimitUsd("-1"), 10);
    assert.equal(readDailyCostLimitUsd("十"), 10);
    assert.equal(readDailyCostLimitUsd("1e3"), 10);
  });

  test("今日の合計が上限以上なら、予約も AI も呼ばずに 429 と日本語（下書き・議事録の両方）", async () => {
    for (const handle of [handlers.handleMergeDraft, handlers.handleMeetingCandidates]) {
      const usage: Row[] = [spent(6), spent(4)];
      const calls: GenerateJsonInput[] = [];
      const supabase = fakeSupabase(tables, true, usage);
      const rpcCalls = spyRpc(supabase);
      const message = await readError(
        await handle(post({ branchId: BRANCH }), {
          supabase,
          generate: fakeGenerate({ items: [], topics: [], candidates: [] }, calls),
          dailyCostLimitUsd: 10,
        }),
        429,
      );
      assert.equal(message, "今日の AI の上限（10 ドル相当）に達しました。明日もう一度試してください。");
      assert.equal(message, handlers.costLimitMessage(10));
      assert.deepEqual(rpcCalls.map((c) => c.name), ["ai_cost_today"], "回数の予約はしない");
      assert.equal(calls.length, 0, "AI を呼ばない");
      assert.equal(usage.length, 2);
    }
  });

  test("上限の手前なら通る。昨日（日本時間）の金額は数えない", async () => {
    const now = new Date("2026-11-28T01:00:00Z"); // 日本時間 11/28 10:00
    const usage: Row[] = [spent(9.99, now), { ...spent(100, new Date("2026-11-27T14:59:59Z")), id: "yesterday" }];
    const res = await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
      supabase: fakeSupabase(tables, true, usage, () => now),
      generate: fakeGenerate({ items: [] }),
      dailyCostLimitUsd: 10,
    });
    assert.equal(res.status, 200);
  });

  test("上限 0 は AI を使わせない（503、合計も読まない）", async () => {
    const supabase = fakeSupabase(tables, true, []);
    const rpcCalls = spyRpc(supabase);
    const calls: GenerateJsonInput[] = [];
    const message = await readError(
      await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
        supabase,
        generate: fakeGenerate({ items: [] }, calls),
        dailyCostLimitUsd: 0,
      }),
      503,
    );
    assert.equal(message, handlers.AI_DISABLED_MESSAGE);
    assert.deepEqual(rpcCalls, []);
    assert.equal(calls.length, 0);
  });

  test("環境変数 AI_DAILY_COST_LIMIT_USD を読み、上限の数字を文言に入れる", async () => {
    const saved = process.env.AI_DAILY_COST_LIMIT_USD;
    try {
      process.env.AI_DAILY_COST_LIMIT_USD = "2.5";
      const message = await readError(
        await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
          supabase: fakeSupabase(tables, true, [spent(2.5)]),
          generate: fakeGenerate({ items: [] }),
        }),
        429,
      );
      assert.ok(message.includes("2.5 ドル相当"));
    } finally {
      if (saved === undefined) delete process.env.AI_DAILY_COST_LIMIT_USD;
      else process.env.AI_DAILY_COST_LIMIT_USD = saved;
    }
  });

  test("合計を読めなければ、お金を守る方を優先して AI を呼ばない（500）", async () => {
    const supabase = fakeSupabase(tables, true, []);
    const target = supabase as unknown as { rpc: (n: string, a: Record<string, unknown>) => Promise<unknown> };
    const rpc = target.rpc;
    target.rpc = (name, args) =>
      name === "ai_cost_today" ? Promise.resolve({ data: null, error: { message: "x" } }) : rpc(name, args);
    const calls: GenerateJsonInput[] = [];
    await readError(
      await handlers.handleMergeDraft(post({ branchId: BRANCH }), { supabase, generate: fakeGenerate({ items: [] }, calls) }),
      500,
    );
    assert.equal(calls.length, 0);
  });

  test("呼んだあとに、予約した行へモデル・トークン数・金額（lib/ai/pricing.ts で計算）を書く", async () => {
    const usage: Row[] = [];
    const supabase = fakeSupabase(tables, true, usage);
    const rpcCalls = spyRpc(supabase);
    const res = await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
      supabase,
      generate: generateWithUsage({ items: [] }, { inputTokens: 1000, outputTokens: 200 }),
    });
    assert.equal(res.status, 200);
    // 既定の AI は Claude なので、予約の前に Claude の分だけの今日・今月の合計も見る
    assert.deepEqual(rpcCalls.map((c) => c.name), [
      "ai_cost_today",
      "claude_cost_since",
      "claude_cost_since",
      "reserve_ai_usage",
      "record_ai_cost",
    ]);
    assert.deepEqual(rpcCalls[4].args, {
      p_usage_id: usage[0].id,
      p_model: "claude-haiku-5-5",
      p_input_tokens: 1000,
      p_output_tokens: 200,
      // 1000 × 0.10 / 100 万 + 200 × 0.50 / 100 万 = 0.0002 ドル
      p_cost_usd: 0.0002,
    });
    assert.equal(usage[0].cost_usd, 0.0002);
  });

  test("書いた金額は次の呼び出しの前の合計に入る（上限に達したら止まる）", async () => {
    const usage: Row[] = [];
    const deps = {
      supabase: fakeSupabase(tables, true, usage),
      // 1 回で 0.6 ドル（Sonnet で入力 0 / 出力 6 万トークン）
      generate: generateWithUsage({ items: [] }, { inputTokens: 0, outputTokens: 60_000 }, "claude-sonnet-5-5"),
      dailyCostLimitUsd: 1,
      // ここで確かめるのは全体の上限なので、Claude の分だけの上限は大きくしておく
      claudeDailyCostLimitUsd: 100,
      claudeMonthlyCostLimitUsd: 100,
    };
    assert.equal((await handlers.handleMergeDraft(post({ branchId: BRANCH }), deps)).status, 200);
    assert.equal((await handlers.handleMergeDraft(post({ branchId: BRANCH }), deps)).status, 200);
    // 合計 1.2 ドル ≥ 1 ドル
    await readError(await handlers.handleMergeDraft(post({ branchId: BRANCH }), deps), 429);
    assert.equal(usage.length, 2);
  });

  test("失敗した呼び出しも、usage が分かれば金額を書く。分からなければ書かない", async () => {
    const withUsage: Row[] = [];
    const failWithUsage = (async (_input: GenerateJsonInput, options?: AiModule.GenerateOptions) => {
      const usage = { inputTokens: 500, outputTokens: 16000 };
      await options?.afterCall?.({ provider: "claude", model: "claude-haiku-5-5", usage });
      throw new AiProviderError("x", "claude", false, "invalid_output", usage);
    }) as unknown as typeof AiModule.generateJson;
    await readError(
      await handlers.handleMergeDraft(post({ branchId: BRANCH }), { supabase: fakeSupabase(tables, true, withUsage), generate: failWithUsage }),
      503,
    );
    assert.equal(withUsage[0].output_tokens, 16000);
    assert.equal(withUsage[0].cost_usd, 0.00805);

    const withoutUsage: Row[] = [];
    const supabase = fakeSupabase(tables, true, withoutUsage);
    const rpcCalls = spyRpc(supabase);
    const res = await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
      supabase,
      generate: generateWithUsage({ items: [] }, null),
    });
    assert.equal(res.status, 200);
    assert.ok(!rpcCalls.some((c) => c.name === "record_ai_cost"), "usage が無ければ書かない");
    assert.equal(withoutUsage[0].cost_usd, undefined);
  });

  test("金額を書けなくても AI の結果は返す（お金はもう使っている）", async () => {
    const supabase = fakeSupabase(tables, true, []);
    const target = supabase as unknown as { rpc: (n: string, a: Record<string, unknown>) => Promise<unknown> };
    const rpc = target.rpc;
    target.rpc = (name, args) =>
      name === "record_ai_cost" ? Promise.resolve({ data: null, error: { code: "x", message: "x" } }) : rpc(name, args);
    const originalError = console.error;
    console.error = () => {};
    try {
      const res = await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
        supabase,
        generate: generateWithUsage({ items: [] }, { inputTokens: 1, outputTokens: 1 }),
      });
      assert.equal(res.status, 200);
    } finally {
      console.error = originalError;
    }
  });

  test("Claude のクレジット切れ（credit_exhausted）は 503 と「クレジットを使い切りました」", async () => {
    const res = await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
      supabase: fakeSupabase(tables),
      generate: failingGenerate(new AiProviderError("x", "claude", false, "credit_exhausted")),
    });
    const message = await readError(res, 503);
    assert.equal(message, "AI のクレジットを使い切りました。管理者に連絡してください（予備の Gemini に切り替えられます）。");
    assert.equal(message, handlers.AI_CREDIT_EXHAUSTED_MESSAGE);
  });
});

// ---------------------------------------------------------------
// Claude で答えた分だけの上限（CLAUDE_DAILY_COST_LIMIT_USD・CLAUDE_MONTHLY_COST_LIMIT_USD）
// ---------------------------------------------------------------
describe("Claude の分だけの金額の上限", () => {
  // 日本時間 2026-11-28 12:00。今日の 0 時は 2026-11-27T15:00Z、今月の 1 日 0 時は 2026-10-31T15:00Z
  const NOW = new Date("2026-11-28T03:00:00Z");
  const clock = () => NOW;

  function claudeSpent(cost: number, at: string, provider: string | null = "claude", model = "claude-haiku-5-5"): Row {
    return { id: `claude-${cost}-${at}`, user_id: USER_B, project_id: PROJECT, kind: "merge_draft", provider, model, created_at: at, cost_usd: cost };
  }

  /** 主の Gemini が失敗し、generateJson が予備の Claude を呼び直す動きをまねる偽物 */
  function geminiFailsThenClaude(claudeCalls: { n: number }) {
    return (async (_input: GenerateJsonInput, options?: AiModule.GenerateOptions) => {
      await options?.beforeFallback?.("claude");
      claudeCalls.n += 1;
      return { data: { items: [] }, provider: "claude", model: "claude-haiku-5-5", usage: null };
    }) as unknown as typeof AiModule.generateJson;
  }

  async function withGeminiPrimary<T>(work: () => Promise<T>): Promise<T> {
    const saved = process.env.AI_PROVIDER;
    process.env.AI_PROVIDER = "gemini";
    try {
      return await work();
    } finally {
      if (saved === undefined) delete process.env.AI_PROVIDER;
      else process.env.AI_PROVIDER = saved;
    }
  }

  /** rpc を差し替えた偽の Supabase（呼ばれた RPC の名前を残す。failClaude なら claude_cost_since を失敗させる） */
  function spySupabase(usage: Row[], rpcNames: string[], failClaude = false) {
    const supabase = fakeSupabase(tables, true, usage, clock);
    const rpc = supabase.rpc.bind(supabase);
    (supabase as unknown as { rpc: unknown }).rpc = (name: string, args: Record<string, unknown>) => {
      rpcNames.push(name);
      if (failClaude && name === "claude_cost_since") return Promise.resolve({ data: null, error: { message: "x" } });
      return rpc(name as never, args as never);
    };
    return supabase;
  }

  test("日本時間の今日の 0 時・今月の 1 日 0 時", () => {
    assert.equal(handlers.startOfJstDay(NOW), "2026-11-27T15:00:00.000Z");
    assert.equal(handlers.startOfJstMonth(NOW), "2026-10-31T15:00:00.000Z");
    // 日本時間では 12 月 1 日 0 時 30 分（UTC ではまだ 11 月）：今月は 12 月
    assert.equal(handlers.startOfJstMonth(new Date("2026-11-30T15:30:00Z")), "2026-11-30T15:00:00.000Z");
    // 日本時間では 11 月 30 日 23 時 59 分：今月は 11 月
    assert.equal(handlers.startOfJstMonth(new Date("2026-11-30T14:59:00Z")), "2026-10-31T15:00:00.000Z");
  });

  test("今日の Claude の分が上限に届いていたら、予備の Claude は呼ばずに 429 と日本語で止める", async () => {
    const usage: Row[] = [claudeSpent(0.3, "2026-11-28T00:00:00Z"), claudeSpent(0.2, "2026-11-27T16:00:00Z")];
    const claudeCalls = { n: 0 };
    const res = await withGeminiPrimary(() =>
      handlers.handleMergeDraft(post({ branchId: BRANCH }), {
        supabase: fakeSupabase(tables, true, usage, clock),
        generate: geminiFailsThenClaude(claudeCalls),
        dailyLimit: 30,
        claudeDailyCostLimitUsd: 0.5,
        claudeMonthlyCostLimitUsd: 5,
        now: clock,
      }),
    );
    const message = await readError(res, 429);
    assert.equal(message, "今日の AI の上限に達しました。AI 以外の機能はそのまま使えます。");
    assert.equal(claudeCalls.n, 0, "Claude は呼ばない");
    assert.deepEqual(
      usage.filter((u) => u.user_id === USER_A).map((u) => u.provider),
      ["gemini"],
      "Claude の分の回数は予約しない（Gemini の 1 回分だけ）",
    );
  });

  test("今月の Claude の分が上限に届いていたら（今日の分は 0 でも）、Claude は呼ばずに 429", async () => {
    // 今月の 1 日 0 時（日本時間）からの分は入る。その 1 秒前（先月）の分は入らない
    const usage: Row[] = [
      claudeSpent(4, "2026-11-01T00:00:00Z"),
      claudeSpent(1, "2026-10-31T15:00:00Z"),
      claudeSpent(9, "2026-10-31T14:59:59Z"),
    ];
    const claudeCalls = { n: 0 };
    const res = await withGeminiPrimary(() =>
      handlers.handleMergeDraft(post({ branchId: BRANCH }), {
        supabase: fakeSupabase(tables, true, usage, clock),
        generate: geminiFailsThenClaude(claudeCalls),
        claudeDailyCostLimitUsd: 0.5,
        claudeMonthlyCostLimitUsd: 5,
        now: clock,
      }),
    );
    assert.equal(await readError(res, 429), handlers.CLAUDE_COST_LIMIT_MESSAGE);
    assert.equal(claudeCalls.n, 0);
  });

  test("上限に届いていなければ予備の Claude を呼ぶ（Gemini の分・先月の分は Claude の合計に入らない）", async () => {
    const usage: Row[] = [
      claudeSpent(0.49, "2026-11-28T00:00:00Z"),
      claudeSpent(3, "2026-11-28T00:00:01Z", "gemini", "gemini-3.5-flash-lite"),
      claudeSpent(4.9, "2026-10-20T00:00:00Z"),
      claudeSpent(4.5, "2026-11-10T00:00:00Z"),
    ];
    const claudeCalls = { n: 0 };
    const res = await withGeminiPrimary(() =>
      handlers.handleMergeDraft(post({ branchId: BRANCH }), {
        supabase: fakeSupabase(tables, true, usage, clock),
        generate: geminiFailsThenClaude(claudeCalls),
        claudeDailyCostLimitUsd: 0.5,
        claudeMonthlyCostLimitUsd: 5,
        now: clock,
      }),
    );
    assert.equal(res.status, 200);
    assert.equal(claudeCalls.n, 1, "Claude を 1 回呼ぶ");
    const body = (await res.json()) as { provider?: string };
    assert.equal(body.provider, "claude");
    assert.deepEqual(usage.filter((u) => u.user_id === USER_A).map((u) => u.provider), ["gemini", "claude"]);
  });

  test("上限 0 は Claude を使わない（合計を読まずに 429）", async () => {
    const claudeCalls = { n: 0 };
    const rpcNames: string[] = [];
    const res = await withGeminiPrimary(() =>
      handlers.handleMeetingCandidates(post({ branchId: BRANCH }), {
        supabase: spySupabase([], rpcNames),
        generate: geminiFailsThenClaude(claudeCalls),
        claudeDailyCostLimitUsd: 0,
        now: clock,
      }),
    );
    assert.equal(await readError(res, 429), handlers.CLAUDE_COST_LIMIT_MESSAGE);
    assert.equal(claudeCalls.n, 0);
    assert.ok(!rpcNames.includes("claude_cost_since"));
  });

  test("Gemini が答えられるときは、Claude の上限に届いていても関係ない", async () => {
    const rpcNames: string[] = [];
    const res = await withGeminiPrimary(() =>
      handlers.handleMergeDraft(post({ branchId: BRANCH }), {
        supabase: spySupabase([claudeSpent(5, "2026-11-28T00:00:00Z")], rpcNames),
        generate: fakeGenerate({ items: [] }),
        claudeDailyCostLimitUsd: 0.5,
        claudeMonthlyCostLimitUsd: 5,
        now: clock,
      }),
    );
    assert.equal(res.status, 200);
    assert.ok(!rpcNames.includes("claude_cost_since"), "Gemini だけのときは Claude の合計を見ない");
  });

  test("Claude の合計を読めなければ、お金を守る方を優先して Claude を呼ばない（500）", async () => {
    const claudeCalls = { n: 0 };
    const res = await withGeminiPrimary(() =>
      handlers.handleMergeDraft(post({ branchId: BRANCH }), {
        supabase: spySupabase([], [], true),
        generate: geminiFailsThenClaude(claudeCalls),
        now: clock,
      }),
    );
    await readError(res, 500);
    assert.equal(claudeCalls.n, 0);
  });

  test("環境変数の読み方：既定は 1 日 0.5・1 か月 5、0 は使わない、正しくない値は既定", async () => {
    const config = await import("@/lib/ai/config");
    assert.equal(config.readClaudeDailyCostLimitUsd(undefined), 0.5);
    assert.equal(config.readClaudeDailyCostLimitUsd(""), 0.5);
    assert.equal(config.readClaudeDailyCostLimitUsd("0"), 0);
    assert.equal(config.readClaudeDailyCostLimitUsd("1.25"), 1.25);
    assert.equal(config.readClaudeDailyCostLimitUsd("-1"), 0.5);
    assert.equal(config.readClaudeDailyCostLimitUsd("abc"), 0.5);
    assert.equal(config.readClaudeMonthlyCostLimitUsd(undefined), 5);
    assert.equal(config.readClaudeMonthlyCostLimitUsd("0"), 0);
    assert.equal(config.readClaudeMonthlyCostLimitUsd("12"), 12);
    assert.equal(config.readClaudeMonthlyCostLimitUsd("Infinity"), 5);
  });
});

// ---------------------------------------------------------------
// /api/ai/health はログインしている人にだけ答える
// ---------------------------------------------------------------
describe("ai/health", () => {
  test("ログインしていなければ 401（設定は返さない）", async () => {
    const res = await handlers.handleAiHealth({ supabase: fakeSupabase(tables, false) });
    await readError(res, 401);
  });

  test("ログインしていれば provider とキーの有無だけを返す（キーの値は返さない）", async () => {
    const saved = { provider: process.env.AI_PROVIDER, gemini: process.env.GEMINI_API_KEY, claude: process.env.ANTHROPIC_API_KEY };
    process.env.AI_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "test-gemini-key-not-real";
    delete process.env.ANTHROPIC_API_KEY;
    try {
      const res = await handlers.handleAiHealth({ supabase: fakeSupabase(tables) });
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("Cache-Control"), "no-store");
      const text = await res.text();
      assert.ok(!text.includes("test-gemini-key-not-real"));
      const body = JSON.parse(text) as Record<string, unknown>;
      assert.equal(body.ok, true);
      assert.equal(body.provider, "gemini");
      assert.equal(body.keyConfigured, true);
      assert.deepEqual(body.keys, { gemini: true, claude: false });
      // 今日の全員の合計の金額と上限（数字だけ）
      assert.equal(body.costTodayUsd, 0);
      assert.equal(body.dailyCostLimitUsd, 10);
    } finally {
      for (const [key, value] of [
        ["AI_PROVIDER", saved.provider],
        ["GEMINI_API_KEY", saved.gemini],
        ["ANTHROPIC_API_KEY", saved.claude],
      ] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});

// ---------------------------------------------------------------
// 指摘5：長い議事録・会話は渡しきれた分だけを渡し、truncated と渡した文字数を返す
// ---------------------------------------------------------------
describe("AI に渡す文字数の上限", () => {
  const row = (id: string, body: string) => ({ id, body, user_id: USER_A });

  test("earliest（議事録）：先頭から入るだけ入れ、境目の 1 通は途中で切る", () => {
    const r = handlers.fitMessagesToBudget([row("1", "あいうえお"), row("2", "かきくけこ"), row("3", "さ")], "earliest", 7, false);
    assert.deepEqual(r.rows.map((m) => m.body), ["あいうえお", "かき"]);
    assert.equal(r.truncated, true);
    assert.equal(r.passedChars, 7);
  });

  test("latest（下書き）：新しい発言から入るだけ入れ、古い順に並べ直す（発言の途中では切らない）", () => {
    // rows は新しい順
    const r = handlers.fitMessagesToBudget([row("3", "新しい"), row("2", "まんなか"), row("1", "古い")], "latest", 6, false);
    assert.deepEqual(r.rows.map((m) => m.id), ["3"]);
    assert.equal(r.truncated, true);
    assert.equal(r.passedChars, 3);
  });

  test("収まれば truncated は false、件数の上限を超えていれば true", () => {
    const ok = handlers.fitMessagesToBudget([row("1", "あ"), row("2", "い")], "earliest", 10, false);
    assert.equal(ok.truncated, false);
    assert.equal(ok.passedChars, 2);
    assert.equal(handlers.fitMessagesToBudget([row("1", "あ")], "earliest", 10, true).truncated, true);
  });

  test("サロゲートペアは 1 文字と数え、途中で割らない", () => {
    const r = handlers.fitMessagesToBudget([row("1", "𠮷𠮷𠮷")], "earliest", 2, false);
    assert.equal(r.rows[0].body, "𠮷𠮷");
    assert.equal(r.passedChars, 2);
  });

  test("議事録が上限（lib/meeting.ts の MEETING_AI_MAX_CHARS）を超えると、応答に truncated と渡した文字数が入る", async () => {
    const { MEETING_AI_MAX_CHARS } = await import("@/lib/meeting");
    const LONG_BRANCH = "d0000000-0000-4000-8000-0000000000ff";
    const chunk = "議".repeat(10000);
    const longTables: Record<string, Row[]> = {
      ...tables,
      branches: [...tables.branches, { id: LONG_BRANCH, project_id: PROJECT, title: "長い会議" }],
      messages: Array.from({ length: 10 }, (_, i) => ({
        id: `f1000000-0000-4000-8000-0000000000${String(i).padStart(2, "0")}`,
        branch_id: LONG_BRANCH,
        user_id: USER_A,
        body: chunk,
        created_at: `2026-11-10T00:00:${String(i).padStart(2, "0")}Z`,
      })),
    };
    const calls: GenerateJsonInput[] = [];
    const res = await handlers.handleMeetingCandidates(post({ branchId: LONG_BRANCH }), {
      supabase: fakeSupabase(longTables),
      generate: fakeGenerate({ topics: [], candidates: [] }, calls),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { truncated?: boolean; passedChars?: number };
    assert.equal(body.truncated, true);
    assert.equal(body.passedChars, MEETING_AI_MAX_CHARS);
    const passed = (calls[0].prompt.match(/議/g) ?? []).length;
    assert.ok(passed <= MEETING_AI_MAX_CHARS + 10, "プロンプトに入る議事録は上限まで");
  });

  test("渡しきれたときは truncated を付けない", async () => {
    const res = await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
      supabase: fakeSupabase(tables),
      generate: fakeGenerate({ items: [] }),
    });
    const body = (await res.json()) as Record<string, unknown>;
    assert.ok(!("truncated" in body));
    assert.ok(!("passedChars" in body));
  });

  test("画面に出す説明", async () => {
    const { describeAiTruncation } = await import("@/lib/meeting");
    assert.equal(
      describeAiTruncation(80000),
      "議事録が長いため、先頭 80,000 文字だけを AI に渡しました。それより後ろの内容は候補に入っていません。",
    );
    assert.ok(describeAiTruncation(60000, "latest").includes("新しい発言から 60,000 文字"));
  });
});

describe("merge-draft：担当・期限（受け入れ第3回）", () => {
  test("メンバーと今日の日付を AI に渡し、偽の応答の期限・担当を欄にして返す", async () => {
    const calls: GenerateJsonInput[] = [];
    const withMembers = {
      ...tables,
      project_members: [
        { project_id: PROJECT, user_id: USER_A },
        { project_id: PROJECT, user_id: USER_B },
      ],
    };
    const res = await handlers.handleMergeDraft(post({ branchId: BRANCH }), {
      supabase: fakeSupabase(withMembers),
      now: () => new Date("2026-11-27T20:00:00Z"),
      generate: fakeGenerate(
        { items: [{ op: "add", kind: "task", title: "見積もりを出す", due_date: "2026-12-04", assignee: "佐藤", source_message_ids: ["m1"] }] },
        calls,
      ),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { items: Record<string, unknown>[] };
    assert.deepEqual(body.items, [
      { op: "add", kind: "task", title: "見積もりを出す", due_date: "2026-12-04", assignee_id: USER_B, source_message_ids: [MSG1] },
    ]);
    assert.equal(calls.length, 1);
    // 日本時間ではもう 11/28
    assert.ok(calls[0].prompt.includes("## 今日\n2026-11-28"));
    assert.ok(calls[0].prompt.includes("- 田中") && calls[0].prompt.includes("- 佐藤"));
  });
});
