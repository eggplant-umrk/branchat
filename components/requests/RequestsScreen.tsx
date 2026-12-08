"use client";

// 反映のお願いの一覧（第7周 PB）：/projects/[projectId]/requests
// プロジェクトの反映のお願いを、進めているもの（下書き・確かめ待ち）・反映ずみ・見送りに分けて並べる。
// 1 件ごとに題名（話し合いの題名）・出した人・日時・状態・項目の数・ぶつかりの印。

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useUser } from "@/lib/supabase/hooks";
import { MERGE_REQUEST_STATUS_LABEL, type MergeRequest } from "@/lib/types/database";
import { useWords } from "@/lib/useWords";
import { MergeHeader } from "@/components/merge/MergeHeader";
import { conflictingRequestIds } from "@/components/merge/conflicts";
import { formatDateTime, toMergeError } from "@/components/merge/shared";

type Row = {
  request: MergeRequest;
  branchTitle: string;
  author: string;
  itemCount: number;
  conflict: boolean;
};

type ListData = { projectName: string; rows: Row[] };

type ListState =
  | { status: "loading" }
  | { status: "not_found" }
  | { status: "error"; message: string }
  | { status: "ready"; data: ListData };

const STATUS_BADGE: Record<MergeRequest["status"], string> = {
  draft: "bg-slate-100 text-slate-700 border-slate-200",
  open: "bg-amber-50 text-amber-700 border-amber-200",
  merged: "bg-emerald-50 text-emerald-700 border-emerald-200",
  rejected: "bg-red-50 text-red-700 border-red-200",
};

/** 一覧の分け方（上から順に出す） */
const SECTIONS: { key: string; heading: string; empty: string; statuses: MergeRequest["status"][] }[] = [
  {
    key: "active",
    heading: "進めているもの（下書き・確かめ待ち）",
    empty: "進めている反映のお願いはありません。",
    statuses: ["open", "draft"],
  },
  { key: "merged", heading: "反映ずみ", empty: "反映ずみの反映のお願いはありません。", statuses: ["merged"] },
  { key: "rejected", heading: "見送り", empty: "見送った反映のお願いはありません。", statuses: ["rejected"] },
];

/** その状態で見せる日時（反映ずみは反映した日時、見送りは見送った日時、ほかは出した・作った日時） */
function shownAt(r: MergeRequest): { label: string; at: string } {
  if (r.status === "merged" && r.merged_at) return { label: "反映", at: r.merged_at };
  if (r.status === "rejected" && r.rejected_at) return { label: "見送り", at: r.rejected_at };
  if (r.status === "open" && r.opened_at) return { label: "出した", at: r.opened_at };
  return { label: "作成", at: r.created_at };
}

async function loadList(projectId: string): Promise<ListState> {
  const supabase = createClient();
  const [projectRes, branchesRes, membersRes, conflictsRes] = await Promise.all([
    supabase.from("projects").select("name").eq("id", projectId).maybeSingle(),
    supabase.from("branches").select("id, title").eq("project_id", projectId),
    supabase.from("project_members").select("user_id").eq("project_id", projectId),
    supabase.rpc("merge_request_conflicts", { p_project_id: projectId }),
  ]);
  if (projectRes.error?.code === "22P02") return { status: "not_found" };
  const firstError = projectRes.error ?? branchesRes.error ?? membersRes.error ?? conflictsRes.error;
  if (firstError) return { status: "error", message: toMergeError(firstError) };
  if (!projectRes.data) return { status: "not_found" };

  const branchTitles = new Map((branchesRes.data ?? []).map((b) => [b.id, b.title]));
  const branchIds = [...branchTitles.keys()];
  let requests: MergeRequest[] = [];
  if (branchIds.length > 0) {
    const { data, error } = await supabase.from("merge_requests").select("*").in("branch_id", branchIds);
    if (error) return { status: "error", message: toMergeError(error) };
    requests = data ?? [];
  }

  const counts = new Map<string, number>();
  if (requests.length > 0) {
    const { data, error } = await supabase
      .from("merge_request_items")
      .select("merge_request_id")
      .in(
        "merge_request_id",
        requests.map((r) => r.id),
      );
    if (error) return { status: "error", message: toMergeError(error) };
    for (const row of data ?? []) counts.set(row.merge_request_id, (counts.get(row.merge_request_id) ?? 0) + 1);
  }

  const memberIds = new Set((membersRes.data ?? []).map((m) => m.user_id));
  const authorIds = [...new Set(requests.map((r) => r.created_by).filter((v): v is string => !!v))];
  const names = new Map<string, string>();
  if (authorIds.length > 0) {
    const { data, error } = await supabase.from("profiles").select("id, display_name").in("id", authorIds);
    if (error) return { status: "error", message: toMergeError(error) };
    for (const p of data ?? []) names.set(p.id, p.display_name || "（名前なし）");
  }

  // AI セッションから出したものは、反映のお願いの画面と同じく「AI セッション（鍵の名前）から」と書く
  const tokenIds = [...new Set(requests.map((r) => r.agent_token_id).filter((v): v is string => !!v))];
  const tokenNames = new Map<string, string>();
  if (tokenIds.length > 0) {
    const { data, error } = await supabase.from("agent_tokens").select("id, name").in("id", tokenIds);
    if (error) return { status: "error", message: toMergeError(error) };
    for (const tk of data ?? []) tokenNames.set(tk.id, tk.name);
  }

  const conflicting = conflictingRequestIds(conflictsRes.data ?? []);
  const rows: Row[] = requests.map((r) => ({
    request: r,
    branchTitle: branchTitles.get(r.branch_id) ?? "（題名の読めない話し合い）",
    author: r.agent_token_id
      ? `AI セッション（${tokenNames.get(r.agent_token_id) ?? "名前なし"}）から`
      : !r.created_by
        ? "（退会したユーザー）"
        : (names.get(r.created_by) ?? (memberIds.has(r.created_by) ? "（名前なし）" : "（退出したメンバー）")),
    itemCount: counts.get(r.id) ?? 0,
    conflict: conflicting.has(r.id),
  }));
  // 新しい順（見せる日時で）
  rows.sort((a, b) => shownAt(b.request).at.localeCompare(shownAt(a.request).at));
  return { status: "ready", data: { projectName: projectRes.data.name, rows } };
}

export function RequestsScreen() {
  const { projectId } = useParams<{ projectId: string }>();
  return <RequestsView key={projectId} projectId={projectId} />;
}

function RequestsView({ projectId }: { projectId: string }) {
  const user = useUser();
  const t = useWords();
  const [state, setState] = useState<ListState>({ status: "loading" });
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return;
    let active = true;
    loadList(projectId)
      .then((next) => {
        if (active) setState(next);
      })
      .catch((e: unknown) => {
        if (active) setState({ status: "error", message: toMergeError(e instanceof Error ? e : null) });
      });
    return () => {
      active = false;
    };
  }, [projectId, userId]);

  const ready = state.status === "ready";
  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <MergeHeader
        crumbs={
          ready
            ? [{ label: state.data.projectName, href: `/projects/${projectId}` }, { label: t("反映のお願いの一覧") }]
            : [{ label: t("反映のお願いの一覧") }]
        }
      />
      <main className="mx-auto w-full max-w-3xl space-y-4 p-4">
        {user === null ? (
          <Notice>
            ログインしてください。
            <Link href="/login" className="ml-2 text-indigo-600 hover:text-indigo-700">
              ログインへ
            </Link>
          </Notice>
        ) : state.status === "loading" ? (
          <p className="text-sm text-slate-500">読み込み中…</p>
        ) : state.status === "not_found" ? (
          <Notice>
            見つからないか、権限がありません。
            <Link href="/projects" className="ml-2 text-indigo-600 hover:text-indigo-700">
              プロジェクト一覧へ戻る
            </Link>
          </Notice>
        ) : state.status === "error" ? (
          <Notice>
            <span role="alert" className="text-red-600">
              {state.message}
            </span>
          </Notice>
        ) : (
          <>
            <div>
              <h1 className="text-lg font-semibold">{t("反映のお願いの一覧")}</h1>
              <p className="mt-1 text-sm text-slate-500">
                {t("このプロジェクトの反映のお願いを、状態ごとに並べています。題名を押すと、その反映のお願いを開きます。")}
              </p>
            </div>
            {SECTIONS.map((section) => {
              const rows = state.data.rows.filter((r) => section.statuses.includes(r.request.status));
              return (
                <section
                  key={section.key}
                  data-testid={`requests-${section.key}`}
                  aria-labelledby={`requests-${section.key}-heading`}
                  className="rounded-lg border border-slate-200 bg-white"
                >
                  <h2
                    id={`requests-${section.key}-heading`}
                    className="border-b border-slate-200 px-4 py-2 text-sm font-semibold"
                  >
                    {t(section.heading)}
                    <span className="ml-2 font-normal text-slate-500">{rows.length} 件</span>
                  </h2>
                  {rows.length === 0 ? (
                    <p className="px-4 py-3 text-sm text-slate-500">{t(section.empty)}</p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {rows.map((row) => (
                        <RequestRow key={row.request.id} projectId={projectId} row={row} />
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </>
        )}
      </main>
    </div>
  );
}

function RequestRow({ projectId, row }: { projectId: string; row: Row }) {
  const t = useWords();
  const r = row.request;
  const at = shownAt(r);
  return (
    <li data-testid="request-row" className="px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${STATUS_BADGE[r.status]}`}>
          {t(MERGE_REQUEST_STATUS_LABEL[r.status])}
        </span>
        <Link
          href={`/projects/${projectId}/branches/${r.branch_id}/merge`}
          className="min-w-0 break-words font-medium text-indigo-600 hover:text-indigo-700"
        >
          {row.branchTitle}
        </Link>
        {row.conflict && (
          <span
            data-testid="conflict-mark"
            title={t("ほかの進めている反映のお願いと、同じ項目を変えよう・終えようとしています")}
            className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800"
          >
            ⚠ {t("ぶつかりあり")}
          </span>
        )}
      </div>
      <p className="mt-1 text-xs text-slate-500">
        <span data-testid="request-author">出した人：{row.author}</span>
        <span className="ml-3">
          {t(at.label)} {formatDateTime(at.at)}
        </span>
        <span className="ml-3">項目 {row.itemCount} 件</span>
      </p>
    </li>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto mt-8 max-w-md rounded-lg border border-slate-200 bg-white p-6 text-center text-sm">
      {children}
    </div>
  );
}
