"use client";

// AI セッション（Claude Code など）から branchat に書き込むためのトークン（画面の言葉は「AI からの書き込み用の鍵」）。プロジェクト画面に置く部品。
// - 最初は閉じた「管理する人の設定」の折りたたみの奥に置く。デモ（匿名ログイン）の人には、プロジェクト画面の側で出さない
// - 使い方（URL・パラメータ名）は画面に出さず、README に任せる
// - 一覧はメンバー全員が見られる（名前・先頭の数文字・作った人・最後に使った時刻・取り消した時刻）
// - 発行・取り消しは owner だけ（RPC issue_agent_token / revoke_agent_token。データベースの側でも確かめる）
// - トークンの値は発行した直後に 1 回だけ表示する（データベースにはハッシュしか無いので、あとから見る方法は無い）
// props は { projectId, isOwner } から変えない（リーダーがプロジェクト画面に組み込む）

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { toJapaneseError } from "@/lib/supabase/hooks";
import { AGENT_TOKEN_COLUMNS, type AgentToken, type IssueAgentTokenResult } from "@/lib/types/database";

export type AgentTokensPanelProps = {
  projectId: string;
  isOwner: boolean;
};

type Notice = { kind: "success" | "error"; text: string };

const dateTimeFormat = new Intl.DateTimeFormat("ja-JP", {
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function formatDateTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : dateTimeFormat.format(d);
}

/** RPC の短いコードを日本語にする（共通の toJapaneseError に無いものだけ） */
function toTokenError(error: { message?: string } | null): string {
  const message = error?.message ?? "";
  if (message.includes("invalid_name")) return "名前は 1〜50 文字で入れてください。";
  if (message.includes("too_many_tokens")) return "鍵は 1 つのプロジェクトに 20 個までです。使っていない鍵を取り消してください。";
  if (message.includes("not_found")) return "プロジェクトが見つからないか、権限がありません。";
  return toJapaneseError(error);
}

function isIssueResult(value: unknown): value is IssueAgentTokenResult {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return typeof v.token === "string" && typeof v.id === "string";
}

type LoadResult = { tokens: AgentToken[]; names: Record<string, string> } | { error: string };

/** 一覧と、発行・取り消しをした人の表示名を読む（ハッシュの列は読めないので、列を選んで読む） */
async function fetchTokens(projectId: string): Promise<LoadResult> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("agent_tokens")
    .select(AGENT_TOKEN_COLUMNS)
    .eq("project_id", projectId)
    .order("created_at", { ascending: false });
  if (error) return { error: toJapaneseError(error) };
  const tokens = (data ?? []) as AgentToken[];
  const ids = Array.from(
    new Set(tokens.flatMap((t) => [t.created_by, t.revoked_by]).filter((id): id is string => Boolean(id))),
  );
  const names: Record<string, string> = {};
  if (ids.length > 0) {
    const { data: profiles } = await supabase.from("profiles").select("id, display_name").in("id", ids);
    for (const p of profiles ?? []) names[p.id] = p.display_name;
  }
  return { tokens, names };
}

export function AgentTokensPanel({ projectId, isOwner }: AgentTokensPanelProps) {
  const [tokens, setTokens] = useState<AgentToken[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("Claude Code 用");
  const [issuing, setIssuing] = useState(false);
  const [issued, setIssued] = useState<IssueAgentTokenResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const apply = useCallback((result: LoadResult) => {
    if ("error" in result) {
      setLoadError(result.error);
      return;
    }
    setLoadError(null);
    setTokens(result.tokens);
    setNames(result.names);
  }, []);

  const load = useCallback(async () => {
    apply(await fetchTokens(projectId));
  }, [apply, projectId]);

  useEffect(() => {
    // 読み込みは画面を開いたとき（とプロジェクトが変わったとき）に 1 回
    let active = true;
    void fetchTokens(projectId).then((result) => {
      if (active) apply(result);
    });
    return () => {
      active = false;
    };
  }, [apply, projectId]);

  async function handleIssue(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed === "") {
      setNotice({ kind: "error", text: "名前を入れてください（例：Claude Code 用）。" });
      return;
    }
    setIssuing(true);
    setNotice(null);
    setIssued(null);
    setCopied(false);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("issue_agent_token", { p_project_id: projectId, p_name: trimmed });
      if (error) {
        setNotice({ kind: "error", text: toTokenError(error) });
        return;
      }
      if (!isIssueResult(data)) {
        setNotice({ kind: "error", text: "思わぬ返事が返ってきました。もう一度試してください。" });
        return;
      }
      setIssued(data);
      await load();
    } finally {
      setIssuing(false);
    }
  }

  async function handleCopy() {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued.token);
      setCopied(true);
    } catch {
      setNotice({ kind: "error", text: "コピーできませんでした。表示されている鍵を選んでコピーしてください。" });
    }
  }

  async function handleRevoke(token: AgentToken) {
    if (!window.confirm(`「${token.name}」を取り消しますか？ 取り消した鍵は元に戻せず、もう使えなくなります。`)) {
      return;
    }
    setRevokingId(token.id);
    setNotice(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("revoke_agent_token", { p_token_id: token.id });
      if (error) {
        setNotice({ kind: "error", text: toTokenError(error) });
        return;
      }
      if (issued?.id === token.id) setIssued(null);
      setNotice({ kind: "success", text: `「${token.name}」を取り消しました。` });
      await load();
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <details className="group rounded-lg border border-slate-200 bg-white" data-testid="agent-tokens-panel">
      <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium text-slate-700 hover:text-slate-900">
        <span className="mr-1 inline-block text-slate-400 transition-transform group-open:rotate-90" aria-hidden>
          ▶
        </span>
        管理する人の設定（AI からの書き込み用の鍵）
      </summary>
      <div className="space-y-4 border-t border-slate-200 p-4">
      <div>
        <h2 className="text-base font-semibold text-slate-900">AI からの書き込み用の鍵</h2>
        <p className="mt-1 text-sm text-slate-500">
          Claude Code などの AI が、このプロジェクトに話し合いを作る・メッセージを送る・反映のお願いの下書きに項目を足すための鍵です。
          反映する・決まったことを直接変える・メンバーの操作はできません。AI が書いたものは、鍵を作った人の名前に「AI セッション」の印を付けて残ります。
        </p>
      </div>

      {isOwner ? (
        <form onSubmit={handleIssue} className="space-y-2">
          <label className="block">
            <span className="text-sm text-slate-700">新しい鍵の名前</span>
            <div className="mt-1 flex gap-2">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={50}
                placeholder="Claude Code 用"
                className="min-w-0 flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none placeholder:text-slate-500"
              />
              <button
                type="submit"
                disabled={issuing}
                className="shrink-0 rounded-md bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {issuing ? "作っています…" : "鍵を作る"}
              </button>
            </div>
          </label>
        </form>
      ) : (
        <p className="text-sm text-slate-500">鍵を作る・取り消すのは、プロジェクトの管理する人だけができます。</p>
      )}

      {issued && (
        <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3" data-testid="agent-token-issued">
          <p className="text-sm font-medium text-amber-900">
            「{issued.name}」の鍵です。この画面を離れると二度と表示できません。今コピーして、安全な場所に保管してください。
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              readOnly
              value={issued.token}
              onFocus={(e) => e.currentTarget.select()}
              aria-label="作った鍵"
              className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900"
            />
            <button
              type="button"
              onClick={handleCopy}
              className="shrink-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
            >
              {copied ? "コピーしました" : "コピー"}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setIssued(null)}
            className="text-xs text-slate-500 underline hover:text-slate-700"
          >
            保管したので閉じる
          </button>
        </div>
      )}

      {notice && (
        <p
          role={notice.kind === "error" ? "alert" : "status"}
          className={`rounded-md px-3 py-2 text-sm ${notice.kind === "error" ? "bg-red-50 text-red-700" : "bg-green-50 text-green-700"}`}
        >
          {notice.text}
        </p>
      )}

      <div>
        <h3 className="text-sm font-medium text-slate-700">鍵の一覧</h3>
        {loadError ? (
          <p role="alert" className="mt-1 text-sm text-red-700">
            {loadError}
          </p>
        ) : tokens === null ? (
          <p className="mt-1 text-sm text-slate-500">読み込み中…</p>
        ) : tokens.length === 0 ? (
          <p className="mt-1 text-sm text-slate-500">まだ鍵はありません。</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-200 rounded-md border border-slate-200">
            {tokens.map((t) => {
              const creator = t.created_by ? (names[t.created_by] ?? "（退出したメンバー）") : "（退会したユーザー）";
              return (
                <li key={t.id} className="flex items-start justify-between gap-3 px-3 py-2" data-testid="agent-token-row">
                  <div className="min-w-0 text-sm">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className={`font-medium ${t.revoked_at ? "text-slate-500 line-through" : "text-slate-900"}`}>
                        {t.name}
                      </span>
                      <code className="text-xs text-slate-500">{t.token_hint}…</code>
                      {t.revoked_at && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">取り消し済み</span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {creator} が {formatDateTime(t.created_at)} に作成
                      {" ・ "}
                      {t.last_used_at ? `最後に使ったのは ${formatDateTime(t.last_used_at)}` : "まだ使われていません"}
                      {t.revoked_at &&
                        ` ・ ${formatDateTime(t.revoked_at)} に${t.revoked_by ? `${names[t.revoked_by] ?? "メンバー"} が` : ""}取り消し`}
                    </p>
                  </div>
                  {isOwner && !t.revoked_at && (
                    <button
                      type="button"
                      onClick={() => handleRevoke(t)}
                      disabled={revokingId === t.id}
                      className="shrink-0 rounded-md border border-red-200 px-2 py-1 text-xs text-red-700 hover:bg-red-50 disabled:opacity-50"
                    >
                      {revokingId === t.id ? "取り消し中…" : "取り消す"}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <p className="text-sm text-slate-500">くわしい使い方は README を見てください。</p>
      </div>
    </details>
  );
}
