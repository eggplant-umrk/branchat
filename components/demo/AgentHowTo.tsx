"use client";

// 開発者の場面（dev）のデモのプロジェクト画面にだけ出す、1 行の入口（第8周 F10）。
// 「AI のセッションから反映のお願いを出すには」を開くと、AI のセッション（Claude Code など）から書き込む口
// （/api/agent/*。lib/agent/handlers.ts）の要点を小さな説明の欄で出す。
// デモ（匿名ログイン）では鍵を作れないので、鍵の作り方は「自分のアカウントのプロジェクトで」と案内するだけ。
// 鍵の値は出さない（例の中は $BRANCHAT_TOKEN という置き場の名前だけ）。言葉は useWords を通す

import { useWords } from "@/lib/useWords";

const ENDPOINTS: readonly { method: string; path: string; what: string }[] = [
  { method: "GET", path: "/api/agent/context", what: "プロジェクトの決まったことと話し合いの一覧を読む" },
  { method: "POST", path: "/api/agent/branches", what: "話し合いを始める（title）" },
  { method: "POST", path: "/api/agent/messages", what: "話し合いに書き込む（branchId, body）" },
  { method: "POST", path: "/api/agent/merge-drafts", what: "反映のお願いの下書きに項目を足す（branchId, items）" },
];

const EXAMPLE = `curl -X POST "$BRANCHAT_URL/api/agent/merge-drafts" \\
  -H "Authorization: Bearer $BRANCHAT_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"branchId":"<話し合いの id>","items":[{"op":"add","kind":"decision","title":"…","source_message_ids":[]}]}'`;

export function AgentHowTo() {
  const t = useWords();
  return (
    <details className="group rounded-lg border border-slate-200 bg-white" data-testid="agent-howto">
      <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium text-indigo-700 hover:text-indigo-800">
        <span className="mr-1 inline-block text-slate-400 transition-transform group-open:rotate-90" aria-hidden>
          ▶
        </span>
        {t("AI のセッションから反映のお願いを出すには")}
      </summary>
      <div className="space-y-3 border-t border-slate-200 p-4 text-sm leading-relaxed text-slate-600">
        <p>
          {t(
            "Claude Code などの AI のセッションから、鍵を使ってこのプロジェクトに書き込めます。AI ができるのは、話し合いを始める・書き込む・反映のお願いの下書きを作るまでです。反映するのは、いつも人が画面で確かめてからです。",
          )}
        </p>
        <ul className="space-y-1.5">
          {ENDPOINTS.map((e) => (
            <li key={e.path} className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
              <code className="shrink-0 font-mono text-xs text-slate-900">
                {e.method} {e.path}
              </code>
              <span className="text-xs text-slate-500">{t(e.what)}</span>
            </li>
          ))}
        </ul>
        <pre className="overflow-x-auto rounded-md bg-slate-900 p-3 text-xs leading-relaxed text-slate-100">
          {/* 例の中の「話し合いの id」も言い換える（エンジニアモードは「ブランチの id」） */}
          <code>{t(EXAMPLE)}</code>
        </pre>
        <p className="text-xs text-slate-500">
          {t(
            "鍵は、自分のアカウントのプロジェクトの「管理する人の設定（AI からの書き込み用の鍵）」で、管理する人が作ります（デモでは作れません）。鍵は AI のセッションの環境変数に入れ、チャットや画面には貼らないでください。",
          )}
        </p>
      </div>
    </details>
  );
}
