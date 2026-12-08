import "server-only";

// AI セッション（Claude Code など）から書き込む口の Route Handler の中身。
// Supabase クライアントを外から渡せるようにしてある（本番は app/api/agent/*/route.ts が
// 公開してよいキーのクライアントを渡す。テストでは偽物を渡す）。
// - Authorization: Bearer <トークン> を受けて sha256 のハッシュにし、security definer の RPC（agent_*）を呼ぶ
// - どのプロジェクトか・取り消されていないか・回数の上限は RPC の中で確かめる
// - エラーは日本語の { error }。トークンの値はログにも応答にも出さない

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/types/database";
import { hashAgentToken, readBearerToken } from "./token";

export type AgentHandlerDeps = {
  supabase: SupabaseClient<Database>;
  /** 1 トークン 1 日の上限。省略時は環境変数 AGENT_DAILY_LIMIT（無ければ 200）。0 は書き込む口を閉じる */
  dailyLimit?: number;
};

/** AGENT_DAILY_LIMIT が無い・正しくないときの上限 */
export const DEFAULT_AGENT_DAILY_LIMIT = 200;
/** データベースの側の頭打ち（migration 0016 の agent_use_token と同じ値） */
export const MAX_AGENT_DAILY_LIMIT = 1000;

/**
 * 環境変数 AGENT_DAILY_LIMIT を読む。
 * 0 は「書き込む口を閉じる」（RPC を呼ばずに 503）。1 以上の整数はその回数（1000 で頭打ち）。ほかは既定の 200
 */
export function readAgentDailyLimit(value: string | undefined = process.env.AGENT_DAILY_LIMIT): number {
  const text = (value ?? "").trim();
  if (!/^\d+$/.test(text)) return DEFAULT_AGENT_DAILY_LIMIT;
  const n = Number(text);
  if (n === 0) return 0;
  return Number.isSafeInteger(n) ? Math.min(n, MAX_AGENT_DAILY_LIMIT) : DEFAULT_AGENT_DAILY_LIMIT;
}

export const AGENT_DISABLED_MESSAGE = "AI セッションから書き込む口は、今は閉じています。";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 受け取る本文の上限（文字数）。中身の長さは RPC が確かめる。これは大きすぎる本文を読まないための目安 */
const MAX_BODY_CHARS = 500_000;

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function json(status: number, body: unknown): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function requireTokenHash(request: Request): string {
  const token = readBearerToken(request.headers.get("authorization"));
  if (!token) {
    throw new HttpError(
      401,
      "トークンがありません。Authorization: Bearer <トークン> を付けてください（トークンはプロジェクトの画面で発行します）。",
    );
  }
  return hashAgentToken(token);
}

function requireLimit(deps: AgentHandlerDeps): number {
  const limit = deps.dailyLimit ?? readAgentDailyLimit();
  if (limit <= 0) throw new HttpError(503, AGENT_DISABLED_MESSAGE);
  return Math.min(limit, MAX_AGENT_DAILY_LIMIT);
}

async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  let text: string;
  try {
    text = await request.text();
  } catch {
    throw new HttpError(400, "リクエストの本文を読めませんでした。");
  }
  if (text.length > MAX_BODY_CHARS) throw new HttpError(413, "リクエストの本文が大きすぎます。");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpError(400, "リクエストの本文が JSON ではありません。");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "リクエストの本文は JSON のオブジェクトにしてください。");
  }
  return body as Record<string, unknown>;
}

function readUuid(body: Record<string, unknown>, key: string, required: boolean): string | null {
  const value = body[key];
  if (value === undefined || value === null) {
    if (required) throw new HttpError(400, `${key} がありません。`);
    return null;
  }
  if (typeof value !== "string" || !UUID_RE.test(value)) throw new HttpError(400, `${key} が正しくありません。`);
  return value;
}

function readText(body: Record<string, unknown>, key: string, required: boolean): string | null {
  const value = body[key];
  if (value === undefined || value === null) {
    if (required) throw new HttpError(400, `${key} がありません。`);
    return null;
  }
  if (typeof value !== "string") throw new HttpError(400, `${key} は文字列にしてください。`);
  return value;
}

type RpcError = { message?: string; details?: string | null; code?: string } | null;

/** RPC のエラー（短いコード）を、状態の番号と日本語にする */
export function agentErrorFromRpc(error: NonNullable<RpcError>): { status: number; message: string } {
  const code = error.message ?? "";
  const nth = error.details && /^\d+$/.test(error.details) ? `${error.details} 番目の項目：` : "";
  switch (code) {
    case "invalid_token":
      return { status: 401, message: "トークンが正しくありません。" };
    case "token_revoked":
      return { status: 401, message: "このトークンは取り消されています。プロジェクトの画面で新しいトークンを発行してください。" };
    case "token_inactive":
      return {
        status: 403,
        message: "トークンを発行した人がもうプロジェクトのメンバーではないため、このトークンは使えません。",
      };
    case "rate_limited":
      return {
        status: 429,
        message: `このトークンの今日の利用回数の上限（${error.details ?? "?"} 回）に達しました。日本時間の 0 時を過ぎてから、もう一度試してください。`,
      };
    case "not_found":
      return { status: 404, message: "話し合いが見つかりません（このトークンのプロジェクトの話し合いにだけ書けます）。" };
    case "parent_not_in_project":
      return { status: 400, message: "parentMainItemId は、このプロジェクトの main 項目にしてください。" };
    case "branch_closed":
      return { status: 409, message: "反映ずみ・終わった話し合いには書けません。" };
    case "merge_request_open":
      return {
        status: 409,
        message: "この話し合いの反映のお願いは確かめ待ちなので、項目を足せません（下書きに戻すかは人が決めます）。",
      };
    case "invalid_title":
      return { status: 400, message: "title は 1〜200 文字にしてください。" };
    case "invalid_body":
      return { status: 400, message: "body は 1〜10000 文字にしてください。" };
    case "invalid_items":
      return { status: 400, message: "items は配列にしてください。" };
    case "no_items":
      return { status: 400, message: "items が空です。" };
    case "too_many_items":
      return { status: 400, message: "items は 1 回に 50 件までにしてください。" };
    case "invalid_item":
      return {
        status: 400,
        message: `${nth}形が正しくありません（op は add / update / close、add は kind と title が要る、kind は decision / task / pending）。`,
      };
    case "target_not_in_project":
      return { status: 400, message: `${nth}target_main_item_id は、このプロジェクトの決まったことの項目にしてください。` };
    case "source_not_in_branch":
      return { status: 400, message: `${nth}source_message_ids は、この話し合いのメッセージにしてください。` };
    default:
      return { status: 500, message: "書き込めませんでした。" };
  }
}

async function callRpc<T>(
  run: () => PromiseLike<{ data: unknown; error: RpcError }>,
  label: string,
): Promise<T> {
  const { data, error } = await run();
  if (error) {
    const mapped = agentErrorFromRpc(error);
    if (mapped.status >= 500) {
      // トークンの値・ハッシュはログに出さない。エラーの分類だけを残す
      console.error(`[${label}] RPC が失敗しました`, { code: error.code ?? null, message: error.message ?? null });
    }
    throw new HttpError(mapped.status, mapped.message);
  }
  if (data === null || data === undefined || typeof data !== "object") {
    console.error(`[${label}] RPC の戻り値の形が違います`);
    throw new HttpError(500, "書き込めませんでした。");
  }
  return data as T;
}

async function run(work: () => Promise<Response>, label: string): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof HttpError) return json(error.status, { error: error.message });
    console.error(`[${label}] 予期しないエラー`, error instanceof Error ? error.name : typeof error);
    return json(500, { error: "サーバーでエラーが起きました。" });
  }
}

export type AgentContextResponse = {
  project: { id: string; name: string };
  token: { id: string; name: string };
  main_items: {
    id: string;
    kind: string;
    title: string;
    body: string;
    status: string;
    due_date: string | null;
    next_review_date: string | null;
  }[];
  branches: {
    id: string;
    title: string;
    state: string;
    origin: string;
    parent_main_item_id: string | null;
    last_message_at: string | null;
    created_at: string;
  }[];
};

/** GET /api/agent/context：プロジェクト名・未完了の main 項目・ブランチの一覧 */
export function handleAgentContext(request: Request, deps: AgentHandlerDeps): Promise<Response> {
  return run(async () => {
    const hash = requireTokenHash(request);
    const limit = requireLimit(deps);
    const data = await callRpc<AgentContextResponse>(
      () => deps.supabase.rpc("agent_get_context", { p_token_hash: hash, p_limit: limit }),
      "agent/context",
    );
    return json(200, data);
  }, "agent/context");
}

/** POST /api/agent/branches { title, parentMainItemId?, body? } → 201 { branch_id, message_id } */
export function handleAgentCreateBranch(request: Request, deps: AgentHandlerDeps): Promise<Response> {
  return run(async () => {
    const hash = requireTokenHash(request);
    const limit = requireLimit(deps);
    const body = await readJsonObject(request);
    const title = readText(body, "title", true) as string;
    const parent = readUuid(body, "parentMainItemId", false);
    const first = readText(body, "body", false);
    const data = await callRpc<{ branch_id: string; message_id: string | null }>(
      () =>
        deps.supabase.rpc("agent_create_branch", {
          p_token_hash: hash,
          p_limit: limit,
          p_title: title,
          ...(parent ? { p_parent_main_item_id: parent } : {}),
          ...(first !== null ? { p_body: first } : {}),
        }),
      "agent/branches",
    );
    return json(201, data);
  }, "agent/branches");
}

/** POST /api/agent/messages { branchId, body } → 201 { message_id, created_at } */
export function handleAgentPostMessage(request: Request, deps: AgentHandlerDeps): Promise<Response> {
  return run(async () => {
    const hash = requireTokenHash(request);
    const limit = requireLimit(deps);
    const body = await readJsonObject(request);
    const branchId = readUuid(body, "branchId", true) as string;
    const text = readText(body, "body", true) as string;
    const data = await callRpc<{ message_id: string; created_at: string }>(
      () =>
        deps.supabase.rpc("agent_post_message", {
          p_token_hash: hash,
          p_limit: limit,
          p_branch_id: branchId,
          p_body: text,
        }),
      "agent/messages",
    );
    return json(201, data);
  }, "agent/messages");
}

/**
 * POST /api/agent/merge-drafts { branchId, items } → 200 { merge_request_id, status: "draft", added, duplicates }
 * items の形は lib/ai/contracts.ts の DraftItem（op, kind, title, body, target_main_item_id, source_message_ids）
 */
export function handleAgentAddDraftItems(request: Request, deps: AgentHandlerDeps): Promise<Response> {
  return run(async () => {
    const hash = requireTokenHash(request);
    const limit = requireLimit(deps);
    const body = await readJsonObject(request);
    const branchId = readUuid(body, "branchId", true) as string;
    if (!Array.isArray(body.items)) throw new HttpError(400, "items は配列にしてください。");
    const data = await callRpc<{ merge_request_id: string; status: string; added: number; duplicates: number }>(
      () =>
        deps.supabase.rpc("agent_add_draft_items", {
          p_token_hash: hash,
          p_limit: limit,
          p_branch_id: branchId,
          p_items: body.items as Json,
        }),
      "agent/merge-drafts",
    );
    return json(200, data);
  }, "agent/merge-drafts");
}
