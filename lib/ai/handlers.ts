import "server-only";

// AI の Route Handler の中身。Supabase クライアントと AI の呼び出しを外から渡せるようにしてある
// （本番は app/api/ai/*/route.ts がログイン中の人の権限のクライアントを渡す。テストでは偽物を渡す）。
// 形は lib/ai/contracts.ts のとおり。エラーは日本語の { error }。

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/types/database";
import { MEETING_AI_MAX_CHARS, charCount } from "@/lib/meeting";
import type { AiErrorResponse, AiInputTruncation, MeetingCandidatesResponse, MergeDraftResponse } from "./contracts";
import {
  MEETING_CANDIDATES_SCHEMA,
  MEETING_CANDIDATES_SYSTEM,
  MERGE_DRAFT_SCHEMA,
  MERGE_DRAFT_SYSTEM,
  buildMeetingPrompt,
  buildMergeDraftPrompt,
  buildRefTable,
  sanitizeDraftItems,
  sanitizeTopics,
  type PromptMainItem,
  type PromptMember,
  type PromptMessage,
} from "./draft";
import {
  getAiConfig,
  readClaudeDailyCostLimitUsd,
  readClaudeMonthlyCostLimitUsd,
  readDailyCostLimitUsd,
} from "./config";
import { generateJson, getAiStatus, type GenerateOptions } from "./index";
import { costUsd } from "./pricing";
import { AiProviderError, type AiProviderName, type AiUsage } from "./types";

export type AiHandlerDeps = {
  supabase: SupabaseClient<Database>;
  /** 省略時は lib/ai の generateJson */
  generate?: typeof generateJson;
  /** 1 人 1 日の上限。省略時は環境変数 AI_DAILY_LIMIT（無ければ 30）。0 は AI を使わせない */
  dailyLimit?: number;
  /** デモ（匿名ログイン）の人の 1 日の上限。省略時は環境変数 AI_DEMO_DAILY_LIMIT（無ければ 5）。0 はデモでは AI を使わせない */
  demoDailyLimit?: number;
  /** 全員の合計の 1 日の金額の上限（米ドル）。省略時は環境変数 AI_DAILY_COST_LIMIT_USD（無ければ 10）。0 は AI を使わせない */
  dailyCostLimitUsd?: number;
  /** Claude で答えた分だけの、今日（日本時間）の全員の金額の上限（米ドル）。省略時は CLAUDE_DAILY_COST_LIMIT_USD（無ければ 0.5）。0 は Claude を使わない */
  claudeDailyCostLimitUsd?: number;
  /** Claude で答えた分だけの、今月（日本時間の 1 日 0 時から）の全員の金額の上限（米ドル）。省略時は CLAUDE_MONTHLY_COST_LIMIT_USD（無ければ 5）。0 は Claude を使わない */
  claudeMonthlyCostLimitUsd?: number;
  /** テスト用の時計（省略時は今の時刻）。Claude の今日・今月の境目を決める */
  now?: () => Date;
};

/** AI_DAILY_LIMIT が無い・正しくないときの上限 */
export const DEFAULT_AI_DAILY_LIMIT = 30;

/**
 * 環境変数 AI_DAILY_LIMIT を読む。
 * 0 は「AI を使わせない」（予約の前に 503 を返す）。1 以上の整数はその回数。ほか（空・負・小数・文字）は既定の 30
 */
/** デモ（匿名ログイン）の人の 1 日の回数の既定 */
export const DEFAULT_AI_DEMO_DAILY_LIMIT = 5;

/**
 * 環境変数 AI_DEMO_DAILY_LIMIT を読む。0 は「デモでは AI を使わせない」。1 以上の整数はその回数。ほかは既定の 5
 */
export function readDemoDailyLimit(value: string | undefined = process.env.AI_DEMO_DAILY_LIMIT): number {
  const text = (value ?? "").trim();
  if (!/^\d+$/.test(text)) return DEFAULT_AI_DEMO_DAILY_LIMIT;
  return Number(text);
}

/** デモの人が 1 日の回数を使い切ったときの言葉。AI 以外は使えることを伝える */
export function demoLimitMessage(limit: number): string {
  return `デモでは、AI の下書きは 1 日 ${limit} 回までです。今日の分を使い切りました。AI 以外の機能（話し合い・決まったことに反映する、など）はそのまま使えます。`;
}

export function readDailyLimit(value: string | undefined = process.env.AI_DAILY_LIMIT): number {
  const text = (value ?? "").trim();
  if (!/^\d+$/.test(text)) return DEFAULT_AI_DAILY_LIMIT;
  const n = Number(text);
  if (n === 0) return 0;
  return Number.isSafeInteger(n) ? n : DEFAULT_AI_DAILY_LIMIT;
}

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 日本時間で今日の 0 時（UTC の ISO 文字列）。RPC reserve_ai_usage も同じ境目で「今日の回数」を数える */
export function startOfJstDay(now: Date): string {
  const jst = new Date(now.getTime() + JST_OFFSET_MS);
  jst.setUTCHours(0, 0, 0, 0);
  return new Date(jst.getTime() - JST_OFFSET_MS).toISOString();
}

/** 日本時間で今月の 1 日 0 時（UTC の ISO 文字列）。Claude の 1 か月の上限は暦の月で数える */
export function startOfJstMonth(now: Date): string {
  const jst = new Date(now.getTime() + JST_OFFSET_MS);
  jst.setUTCDate(1);
  jst.setUTCHours(0, 0, 0, 0);
  return new Date(jst.getTime() - JST_OFFSET_MS).toISOString();
}

type AiUsageKind = "merge_draft" | "meeting_candidates";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 下書き用に読む会話の上限（新しいほうから） */
const MERGE_MESSAGE_LIMIT = 300;
const MERGE_CHAR_BUDGET = 60_000;
/**
 * 議事録として読む最初の方のメッセージの上限。
 * 文字数の予算は取り込み側（lib/meeting.ts）と同じ値を使う。取り込みは 1 通 1 万文字以下に分けるが、
 * 段落の切れ目で分けるため 1 通が短くなることもあるので、件数には余裕を持たせる
 */
const MEETING_MESSAGE_LIMIT = 50;
const MEETING_CHAR_BUDGET = MEETING_AI_MAX_CHARS;
const MAIN_ITEM_LIMIT = 200;

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function json<T>(status: number, body: T): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function errorResponse(status: number, message: string): Response {
  return json<AiErrorResponse>(status, { error: message });
}

async function readBranchId(request: Request): Promise<string> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new HttpError(400, "リクエストの形が正しくありません。");
  }
  const branchId = (body as { branchId?: unknown } | null)?.branchId;
  if (typeof branchId !== "string" || !UUID_RE.test(branchId)) {
    throw new HttpError(400, "branchId が正しくありません。");
  }
  return branchId;
}

async function requireUser(supabase: SupabaseClient<Database>): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new HttpError(401, "ログインしてください。");
  return data.user.id;
}

/** AI_DAILY_LIMIT=0 のときの文言 */
export const AI_DISABLED_MESSAGE = "AI は使わない設定になっています。AI を使わずに進めてください。";

function limitError(limit: number): HttpError {
  return new HttpError(
    429,
    `今日の AI の利用回数の上限（${limit} 回）に達しました。日本時間の 0 時を過ぎてから、もう一度試してください。`,
  );
}

/** 金額の上限の表示（10 → "10"、2.5 → "2.5"） */
function formatUsd(value: number): string {
  return String(Math.round(value * 1_000_000) / 1_000_000);
}

/** 全員の合計の 1 日の金額の上限に達したときの文言 */
export function costLimitMessage(limitUsd: number): string {
  return `今日の AI の上限（${formatUsd(limitUsd)} ドル相当）に達しました。明日もう一度試してください。`;
}

/** 今日（日本時間）の全員の AI の金額の合計（米ドル）。読めなければ null */
async function readCostToday(supabase: SupabaseClient<Database>): Promise<number | null> {
  const { data, error } = await supabase.rpc("ai_cost_today");
  if (error) return null;
  // numeric は文字列で返ることもある
  const total: unknown = typeof data === "string" ? Number(data) : data;
  return typeof total === "number" && Number.isFinite(total) ? total : null;
}

/**
 * AI を呼ぶ前の確かめ：今日の全員の金額の合計が上限（AI_DAILY_COST_LIMIT_USD）以上なら、AI を呼ばずに 429。
 * 上限 0 は「AI を使わせない」。合計を読めなければ、お金を守る方を優先して呼ばない（500）。
 * 合計は呼ぶ前に見るだけなので、同時に呼ばれると最後の数回の分だけ上限を少し超えることはある。
 */
async function checkCostLimit(deps: AiHandlerDeps): Promise<void> {
  const limit = deps.dailyCostLimitUsd ?? readDailyCostLimitUsd();
  if (limit <= 0) throw new HttpError(503, AI_DISABLED_MESSAGE);
  const total = await readCostToday(deps.supabase);
  if (total === null) throw new HttpError(500, "今日の AI の金額の合計を読めませんでした。");
  if (total >= limit) throw new HttpError(429, costLimitMessage(limit));
}

/** Claude で答えた分だけの上限（今日・今月）に届いたときの文言。月の上限でも同じ言葉にする */
export const CLAUDE_COST_LIMIT_MESSAGE = "今日の AI の上限に達しました。AI 以外の機能はそのまま使えます。";

/** p_since から後ろの、全員の Claude で答えた分の金額の合計（米ドル）。読めなければ null */
async function readClaudeCostSince(supabase: SupabaseClient<Database>, since: string): Promise<number | null> {
  const { data, error } = await supabase.rpc("claude_cost_since", { p_since: since });
  if (error) return null;
  const total: unknown = typeof data === "string" ? Number(data) : data;
  return typeof total === "number" && Number.isFinite(total) ? total : null;
}

/**
 * Claude を呼ぶ前の確かめ：Claude で答えた分の今日・今月（どちらも日本時間、全員分）の合計が、
 * それぞれの上限（CLAUDE_DAILY_COST_LIMIT_USD・CLAUDE_MONTHLY_COST_LIMIT_USD）以上なら、Claude を呼ばずに 429。
 * 上限 0 は「Claude を使わない」（合計を読まずに止める）。合計を読めなければ、お金を守る方を優先して呼ばない（500）。
 * Gemini を呼ぶときはここを通らない（Gemini が答えられるときは、この上限は関係ない）
 */
async function checkClaudeCostLimit(deps: AiHandlerDeps): Promise<void> {
  const daily = deps.claudeDailyCostLimitUsd ?? readClaudeDailyCostLimitUsd();
  const monthly = deps.claudeMonthlyCostLimitUsd ?? readClaudeMonthlyCostLimitUsd();
  if (daily <= 0 || monthly <= 0) throw new HttpError(429, CLAUDE_COST_LIMIT_MESSAGE);
  const now = (deps.now ?? (() => new Date()))();
  const [today, month] = await Promise.all([
    readClaudeCostSince(deps.supabase, startOfJstDay(now)),
    readClaudeCostSince(deps.supabase, startOfJstMonth(now)),
  ]);
  if (today === null || month === null) throw new HttpError(500, "今日の AI の金額の合計を読めませんでした。");
  if (today >= daily || month >= monthly) throw new HttpError(429, CLAUDE_COST_LIMIT_MESSAGE);
}

/**
 * 今日（日本時間）の回数を数え、上限に達していなければ 1 回分を記録する。AI を呼ぶ直前に呼ぶ。
 * 記録は AI を呼ぶ前に入れるので、AI の呼び出しが失敗しても 1 回と数える。
 * 数える・入れるは RPC reserve_ai_usage の中で 1 つのトランザクションで行う。同じ人の呼び出しは
 * advisory lock で順番に並ぶので、同時に来ても上限を超えず、最後の 1 回が無駄にもならない。
 * その前に、全員の合計の金額の上限を見る（上限なら回数を使わない）。Claude を呼ぶときは、Claude の分だけの上限も見る。
 * 返り値は入れた行の id（呼んだあとに金額を書くため）。id が返らなければ null
 */
async function reserveUsage(
  deps: AiHandlerDeps,
  projectId: string,
  kind: AiUsageKind,
  provider: AiProviderName | null,
  extra = 0,
): Promise<string | null> {
  // デモ（匿名ログイン）の人は、1 日の回数を AI_DEMO_DAILY_LIMIT（既定 5）までにする
  const { data: who } = await deps.supabase.auth.getUser();
  const isDemo = who.user?.is_anonymous === true;
  const limit = isDemo ? (deps.demoDailyLimit ?? readDemoDailyLimit()) : (deps.dailyLimit ?? readDailyLimit());
  // 上限 0 は「AI を使わせない」設定。回数を記録せず、AI も呼ばない
  if (limit <= 0) throw new HttpError(503, AI_DISABLED_MESSAGE);
  await checkCostLimit(deps);
  // Claude（予備で呼ぶときも、AI_PROVIDER=claude で主のときも）は、Claude の分だけの今日・今月の上限も見る
  if (provider === "claude") await checkClaudeCostLimit(deps);
  const { data, error } = await deps.supabase.rpc("reserve_ai_usage", {
    p_project_id: projectId,
    p_kind: kind,
    // extra：予備の Claude の行の数（回数には数えない分。下の prepareUsage）
    p_limit: limit + extra,
    p_provider: provider,
  });
  const result = data as { allowed?: unknown; id?: unknown } | null;
  if (error || !result || typeof result.allowed !== "boolean") {
    throw new HttpError(500, "AI の利用回数を記録できませんでした。");
  }
  if (!result.allowed) {
    if (isDemo) throw new HttpError(429, demoLimitMessage(limit));
    throw limitError(limit);
  }
  return typeof result.id === "string" ? result.id : null;
}

/**
 * 呼んだあとに、その呼び出しの行へモデル・トークン数・金額を書く（失敗した呼び出しも usage が分かれば書く）。
 * 書けなくても AI の結果は返す（お金はもう使っている）。失敗はログに残す（キーや本文は出さない）
 */
async function recordCost(
  supabase: SupabaseClient<Database>,
  usageId: string | null,
  model: string,
  usage: AiUsage | null,
  label: string,
): Promise<void> {
  if (!usage) return;
  if (!usageId) {
    console.error(`[${label}] AI の金額を書く行が分かりません`);
    return;
  }
  const { error } = await supabase.rpc("record_ai_cost", {
    p_usage_id: usageId,
    p_model: model,
    p_input_tokens: Math.max(0, Math.round(usage.inputTokens)),
    p_output_tokens: Math.max(0, Math.round(usage.outputTokens)),
    p_cost_usd: costUsd(model, usage),
  });
  if (error) console.error(`[${label}] AI の金額を記録できませんでした`, { code: error.code });
}

/**
 * 今日（日本時間）の自分の、予備の Claude の行の数（主が Gemini のときだけ呼ぶ）。
 * 読めなければ 0（そのときは前のとおり 2 回分に数える。多めに数える方に倒す）
 */
async function countSpareRowsToday(deps: AiHandlerDeps): Promise<number> {
  try {
    const { data: who } = await deps.supabase.auth.getUser();
    const uid = who.user?.id;
    if (!uid) return 0;
    const since = startOfJstDay((deps.now ?? (() => new Date()))());
    const { count, error } = await deps.supabase
      .from("ai_usage")
      .select("id", { count: "exact", head: true })
      .eq("user_id", uid)
      .eq("provider", "claude")
      .gte("created_at", since);
    return !error && typeof count === "number" && count > 0 ? count : 0;
  } catch {
    return 0;
  }
}

/**
 * 1 回の AI の呼び出しの前後の記録をまとめる：呼ぶ前に予約（金額と回数の上限）、呼んだあとに金額を書く。
 * フォールバックで 2 つめの AI を呼ぶときも、呼ぶ直前に同じ確かめと予約をする
 */
async function prepareUsage(
  deps: AiHandlerDeps,
  projectId: string,
  kind: AiUsageKind,
  label: string,
): Promise<Pick<GenerateOptions, "beforeFallback" | "afterCall">> {
  const primary = getAiConfig().provider;
  // 予備の Claude に切り替わった 1 回は、1 回として数える（12/3 ユーザーの決め）。
  // 金額の上限（Claude の分）を正しく数えるため、予備の Claude の行は provider='claude' で別に入れたまま、
  // 回数の上限にはその行の数を足して、数えないようにする。主が Gemini のときの Claude の行は、すべて予備の分
  const spare = primary === "gemini" ? await countSpareRowsToday(deps) : 0;
  let usageId = await reserveUsage(deps, projectId, kind, primary, spare);
  return {
    beforeFallback: async (provider) => {
      // いまの 1 回の分（主の行）はもう入っているので、その分と、これまでの予備の行の分を足す
      usageId = await reserveUsage(deps, projectId, kind, provider, spare + 1);
    },
    afterCall: (call) => recordCost(deps.supabase, usageId, call.model, call.usage, label),
  };
}

/** RLS が効くので、メンバーでないブランチは見つからない（404） */
async function loadBranch(supabase: SupabaseClient<Database>, branchId: string) {
  const { data, error } = await supabase
    .from("branches")
    .select("id, project_id, title")
    .eq("id", branchId)
    .maybeSingle();
  if (error) throw new HttpError(500, "話し合いを読めませんでした。");
  if (!data) throw new HttpError(404, "話し合いが見つからないか、見る権限がありません。");
  return data;
}

async function loadOpenMainItems(supabase: SupabaseClient<Database>, projectId: string): Promise<PromptMainItem[]> {
  const { data, error } = await supabase
    .from("main_items")
    .select("id, kind, title, body")
    .eq("project_id", projectId)
    .eq("status", "open")
    .order("created_at", { ascending: true })
    .limit(MAIN_ITEM_LIMIT);
  if (error) throw new HttpError(500, "決まったことの項目を読めませんでした。");
  return (data ?? []).map((row) => ({ id: row.id, kind: row.kind, title: row.title, body: row.body ?? "" }));
}

/** 担当にできるメンバー（表示名が読めない人は「メンバー1」などで代える）。読めなければ空（担当は入れない） */
async function loadMembers(supabase: SupabaseClient<Database>, projectId: string): Promise<PromptMember[]> {
  const { data, error } = await supabase.from("project_members").select("user_id").eq("project_id", projectId);
  if (error || !data || data.length === 0) return [];
  const ids = data.map((m) => m.user_id);
  const { data: profiles } = await supabase.from("profiles").select("id, display_name").in("id", ids);
  const names = new Map((profiles ?? []).map((p) => [p.id, p.display_name?.trim() ?? ""]));
  return ids.map((id, i) => ({ id, name: names.get(id) || `メンバー${i + 1}` }));
}

/** 日本時間の今日（YYYY-MM-DD）。「12/4 まで」「金曜まで」を日付にするために AI に渡す */
function jstDate(now: Date): string {
  return new Date(now.getTime() + JST_OFFSET_MS).toISOString().slice(0, 10);
}

type MessageRow = { id: string; body: string; user_id: string | null };

export type LoadedMessages = {
  /** 古い順 */
  rows: MessageRow[];
  /** 読んだ範囲の外にも本文があった（件数の上限・文字数の予算で切った） */
  truncated: boolean;
  /** AI に渡す本文の文字数（charCount で数える） */
  passedChars: number;
};

/**
 * メッセージを文字数の予算に収める（rows は読んだ順：latest は新しい順、earliest は古い順）。
 * - latest（下書き）：新しい発言から入るだけ入れる。入らない古い発言は外す（発言の途中では切らない）
 * - earliest（議事録）：先頭から入るだけ入れ、予算の境目にかかった 1 通は途中で切る
 * hasMore は「件数の上限より多くのメッセージがあった」。
 */
export function fitMessagesToBudget(
  rows: MessageRow[],
  mode: "latest" | "earliest",
  budget: number,
  hasMore: boolean,
): LoadedMessages {
  const kept: MessageRow[] = [];
  let total = 0;
  let truncated = hasMore;
  for (const row of rows) {
    const len = charCount(row.body);
    if (total + len <= budget) {
      kept.push(row);
      total += len;
      continue;
    }
    truncated = true;
    const rest = budget - total;
    if (mode === "earliest" && rest > 0) {
      kept.push({ ...row, body: Array.from(row.body).slice(0, rest).join("") });
      total += rest;
    } else if (kept.length === 0) {
      // 1 通目から予算を超える（下書きでは起きないはずだが念のため）：その 1 通の頭だけ渡す
      kept.push({ ...row, body: Array.from(row.body).slice(0, budget).join("") });
      total = budget;
    }
    break;
  }
  return { rows: mode === "latest" ? kept.reverse() : kept, truncated, passedChars: total };
}

async function loadMessages(
  supabase: SupabaseClient<Database>,
  branchId: string,
  mode: "latest" | "earliest",
): Promise<LoadedMessages> {
  const limit = mode === "latest" ? MERGE_MESSAGE_LIMIT : MEETING_MESSAGE_LIMIT;
  // 1 件多く読んで、上限より後ろにもメッセージがあるかを知る
  const { data, error } = await supabase
    .from("messages")
    .select("id, body, user_id")
    .eq("branch_id", branchId)
    .order("created_at", { ascending: mode === "earliest" })
    .order("id", { ascending: mode === "earliest" })
    .limit(limit + 1);
  if (error) throw new HttpError(500, "メッセージを読めませんでした。");
  const rows = data ?? [];
  const budget = mode === "latest" ? MERGE_CHAR_BUDGET : MEETING_CHAR_BUDGET;
  return fitMessagesToBudget(rows.slice(0, limit), mode, budget, rows.length > limit);
}

function truncationFields(loaded: LoadedMessages): AiInputTruncation {
  return loaded.truncated ? { truncated: true, passedChars: loaded.passedChars } : {};
}

/** 発言者の表示名。読めなければ「メンバー1」などで代える */
async function toPromptMessages(supabase: SupabaseClient<Database>, rows: MessageRow[]): Promise<PromptMessage[]> {
  const userIds = [...new Set(rows.flatMap((r) => (r.user_id ? [r.user_id] : [])))];
  const names = new Map<string, string>();
  if (userIds.length > 0) {
    const { data } = await supabase.from("profiles").select("id, display_name").in("id", userIds);
    for (const p of data ?? []) {
      if (p.display_name?.trim()) names.set(p.id, p.display_name.trim());
    }
  }
  return rows.map((r) => ({
    id: r.id,
    body: r.body,
    author:
      r.user_id === null
        ? "（退会したユーザー）"
        : (names.get(r.user_id) ?? `メンバー${userIds.indexOf(r.user_id) + 1}`),
  }));
}

/** Gemini が 429（無料枠の上限）を返したときに画面に出す言葉。AI 以外の機能はそのまま使える */
export const GEMINI_FREE_TIER_EXHAUSTED_MESSAGE =
  "今日の AI の無料枠を使い切りました。しばらくしてから試してください。";

/**
 * Claude のクレジット（残高）を使い切った・支払いの問題・組織の支出の上限のときに画面に出す言葉。
 * Claude のクレジットは月ごとで支払い方法を入れていないので、使い切っても課金されず止まるだけ。
 * 予備の Gemini には、管理者が AI_PROVIDER=gemini に変えて切り替える（自動では切り替えない）
 */
export const AI_CREDIT_EXHAUSTED_MESSAGE =
  "AI のクレジットを使い切りました。管理者に連絡してください（予備の Gemini に切り替えられます）。";

function aiErrorResponse(error: AiProviderError): Response {
  switch (error.code) {
    case "missing_key":
      return errorResponse(503, "AI の設定がまだ済んでいません。管理者に連絡してください。");
    case "not_implemented":
      return errorResponse(501, "この AI の呼び出しはまだ使えません。");
    case "rate_limited":
      // Gemini の 429 は、無料枠の上限に当たったとき。再試行は繰り返さず（AI_FALLBACK が無ければ Claude にも回らない）、そのまま伝える
      if (error.provider === "gemini") {
        return errorResponse(429, GEMINI_FREE_TIER_EXHAUSTED_MESSAGE);
      }
      return errorResponse(503, "AI が混み合っています。しばらくしてからもう一度試してください。");
    case "credit_exhausted":
      return errorResponse(503, AI_CREDIT_EXHAUSTED_MESSAGE);
    case "unavailable":
      return errorResponse(503, "AI が一時的に使えません。しばらくしてからもう一度試してください。");
    case "invalid_output":
      return errorResponse(503, "AI の応答を読み取れませんでした。もう一度試してください。");
    default:
      return errorResponse(503, "AI を呼び出せませんでした。");
  }
}

async function run(work: () => Promise<Response>, label: string): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof HttpError) return errorResponse(error.status, error.message);
    if (error instanceof AiProviderError) {
      // キーの値は AiProviderError の文言に入らない。provider と分類だけを記録する
      console.error(`[${label}] AI の呼び出しに失敗しました`, { provider: error.provider, code: error.code });
      return aiErrorResponse(error);
    }
    console.error(`[${label}] 予期しないエラー`, error instanceof Error ? error.name : typeof error);
    return errorResponse(500, "サーバーでエラーが起きました。");
  }
}

/**
 * GET /api/ai/health。ログインしている人にだけ、provider 名とキーが設定されているか（true/false）を返す。
 * キーの値そのものは絶対に返さない。ログインしていなければ 401
 */
export function handleAiHealth(
  deps: Pick<AiHandlerDeps, "supabase" | "dailyCostLimitUsd" | "claudeDailyCostLimitUsd" | "claudeMonthlyCostLimitUsd" | "now">,
): Promise<Response> {
  return run(async () => {
    await requireUser(deps.supabase);
    const status = getAiStatus();
    const now = (deps.now ?? (() => new Date()))();
    return json(200, {
      // 今日（日本時間）の全員の AI の金額の合計と上限（米ドル、数字だけ）。合計を読めなければ null
      costTodayUsd: await readCostToday(deps.supabase),
      dailyCostLimitUsd: deps.dailyCostLimitUsd ?? readDailyCostLimitUsd(),
      // Claude で答えた分だけの今日・今月（日本時間、全員分）の合計と上限（米ドル）。合計を読めなければ null
      claudeCostTodayUsd: await readClaudeCostSince(deps.supabase, startOfJstDay(now)),
      claudeCostMonthUsd: await readClaudeCostSince(deps.supabase, startOfJstMonth(now)),
      claudeDailyCostLimitUsd: deps.claudeDailyCostLimitUsd ?? readClaudeDailyCostLimitUsd(),
      claudeMonthlyCostLimitUsd: deps.claudeMonthlyCostLimitUsd ?? readClaudeMonthlyCostLimitUsd(),
      // 回数の上限（数字だけ。公開版の設定がコードの既定どおりかを確かめるため、12/3）
      dailyLimit: readDailyLimit(),
      demoDailyLimit: readDemoDailyLimit(),
      ok: true,
      provider: status.provider,
      model: status.model,
      fallback: status.fallback,
      // Gemini が失敗したときに Claude（有料）に切り替わる設定になっているか。AI_FALLBACK=true でも Claude のキーが無ければ false
      fallbackToClaude: status.fallbackToClaude,
      // 有料の Claude が呼ばれうるか（Claude が既定か、切り替わる設定のとき）
      claudeMayBeCalled: status.claudeMayBeCalled,
      keyConfigured: status.keys[status.provider],
      keys: status.keys,
    });
  }, "ai/health");
}

/** POST /api/ai/merge-draft */
export function handleMergeDraft(request: Request, deps: AiHandlerDeps): Promise<Response> {
  return run(async () => {
    const generate = deps.generate ?? generateJson;
    await requireUser(deps.supabase);
    const branchId = await readBranchId(request);
    const branch = await loadBranch(deps.supabase, branchId);

    const [mainItems, loaded, members] = await Promise.all([
      loadOpenMainItems(deps.supabase, branch.project_id),
      loadMessages(deps.supabase, branch.id, "latest"),
      loadMembers(deps.supabase, branch.project_id),
    ]);
    const context = { today: jstDate((deps.now ?? (() => new Date()))()), members };
    if (loaded.rows.length === 0) throw new HttpError(400, "この話し合いにはまだメッセージがありません。");
    const messages = await toPromptMessages(deps.supabase, loaded.rows);

    // 呼ぶ前：今日の金額の合計と回数の上限を見て 1 回分を予約する。フォールバックで Claude を呼ぶときは、呼ぶ直前にもう 1 回分。
    // 呼んだあと：その回の金額を記録する
    const usageHooks = await prepareUsage(deps, branch.project_id, "merge_draft", "ai/merge-draft");

    const result = await generate<{ items?: unknown }>({
      system: MERGE_DRAFT_SYSTEM,
      prompt: buildMergeDraftPrompt(branch.title, mainItems, messages, context),
      schema: MERGE_DRAFT_SCHEMA,
      temperature: 0.2,
      maxOutputTokens: 8192,
    }, usageHooks);

    const items = sanitizeDraftItems(result.data?.items, buildRefTable(messages, mainItems, members), context);
    return json<MergeDraftResponse>(200, {
      items,
      provider: result.provider,
      model: result.model,
      ...truncationFields(loaded),
    });
  }, "ai/merge-draft");
}

/** POST /api/ai/meeting-candidates */
export function handleMeetingCandidates(request: Request, deps: AiHandlerDeps): Promise<Response> {
  return run(async () => {
    const generate = deps.generate ?? generateJson;
    await requireUser(deps.supabase);
    const branchId = await readBranchId(request);
    const branch = await loadBranch(deps.supabase, branchId);

    const [mainItems, loaded, members] = await Promise.all([
      loadOpenMainItems(deps.supabase, branch.project_id),
      loadMessages(deps.supabase, branch.id, "earliest"),
      loadMembers(deps.supabase, branch.project_id),
    ]);
    const context = { today: jstDate((deps.now ?? (() => new Date()))()), members };
    if (loaded.rows.length === 0) throw new HttpError(400, "この話し合いにはまだ議事録がありません。");
    const messages = await toPromptMessages(deps.supabase, loaded.rows);

    // 呼ぶ前：今日の金額の合計と回数の上限を見て 1 回分を予約する。フォールバックで Claude を呼ぶときは、呼ぶ直前にもう 1 回分。
    // 呼んだあと：その回の金額を記録する
    const usageHooks = await prepareUsage(deps, branch.project_id, "meeting_candidates", "ai/meeting-candidates");

    const result = await generate<{ topics?: unknown; candidates?: unknown }>({
      system: MEETING_CANDIDATES_SYSTEM,
      prompt: buildMeetingPrompt(branch.title, mainItems, messages, context),
      schema: MEETING_CANDIDATES_SCHEMA,
      temperature: 0.2,
      maxOutputTokens: 8192,
    }, usageHooks);

    const refs = buildRefTable(messages, mainItems, members);
    return json<MeetingCandidatesResponse>(200, {
      topics: sanitizeTopics(result.data?.topics),
      candidates: sanitizeDraftItems(result.data?.candidates, refs, context),
      provider: result.provider,
      model: result.model,
      ...truncationFields(loaded),
    });
  }, "ai/meeting-candidates");
}
