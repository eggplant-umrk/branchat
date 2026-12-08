"use client";

// プロジェクト一覧と作成
import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { toJapaneseError } from "@/lib/supabase/hooks";
import type { Project } from "@/lib/types/database";
import { AppHeader } from "@/components/site/AppHeader";

type ListState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ok"; projects: Project[] };

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("ja-JP", { year: "numeric", month: "short", day: "numeric" });
}

async function fetchProjects(): Promise<ListState> {
  try {
    const supabase = createClient();
    // 自分が入っているものだけが RLS で返ってくる
    const { data, error } = await supabase
      .from("projects")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) return { status: "error", message: toJapaneseError(error) };
    return { status: "ok", projects: data ?? [] };
  } catch (err) {
    return { status: "error", message: toJapaneseError(err instanceof Error ? err : null) };
  }
}

export function ProjectListScreen() {
  const router = useRouter();
  const [list, setList] = useState<ListState>({ status: "loading" });
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchProjects().then((state) => {
      if (active) setList(state);
    });
    return () => {
      active = false;
    };
  }, []);

  const reload = useCallback(async () => {
    setList({ status: "loading" });
    setList(await fetchProjects());
  }, []);

  async function handleCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed === "") {
      setCreateError("プロジェクト名を入れてください。");
      return;
    }
    if (trimmed.length > 100) {
      setCreateError("プロジェクト名は 100 文字以内にしてください。");
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("projects")
        .insert({ name: trimmed })
        .select("id")
        .single();
      if (error) {
        setCreateError(toJapaneseError(error));
        return;
      }
      router.push(`/projects/${data.id}`);
    } catch (err) {
      setCreateError(toJapaneseError(err instanceof Error ? err : null));
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-slate-50">
      {/* ほかの画面と同じ上の帯。狭い画面ではロゴをマークだけにし、視点の切り替え・使い方・ログアウトがはみ出さないように（第8周 G2：幅 375 で 399 になっていた） */}
      <AppHeader current={null} />

      <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 p-4 sm:p-6">
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="text-base font-bold text-slate-900">新しいプロジェクト</h2>
          <form onSubmit={handleCreate} className="mt-3 flex gap-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="プロジェクト名"
              maxLength={100}
              required
              aria-label="プロジェクト名"
              className="min-w-0 flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none placeholder:text-slate-500"
            />
            <button
              type="submit"
              disabled={creating}
              className="shrink-0 rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {creating ? "作成中…" : "作成"}
            </button>
          </form>
          {createError && (
            <p role="alert" className="mt-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
              {createError}
            </p>
          )}
        </section>

        <section>
          <h2 className="mb-2 text-base font-bold text-slate-900">プロジェクト一覧</h2>
          {list.status === "loading" && <p className="text-sm text-slate-500">読み込み中…</p>}
          {list.status === "error" && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              <p>一覧を読み込めませんでした。{list.message}</p>
              <button
                type="button"
                onClick={reload}
                className="mt-2 rounded-md border border-red-300 bg-white px-3 py-1 text-red-700 hover:bg-red-100"
              >
                もう一度読み込む
              </button>
            </div>
          )}
          {list.status === "ok" && list.projects.length === 0 && (
            <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
              まだプロジェクトがありません。上のフォームから作るか、メンバーに追加してもらってください。
            </p>
          )}
          {list.status === "ok" && list.projects.length > 0 && (
            <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
              {list.projects.map((project) => (
                <li key={project.id}>
                  <Link
                    href={`/projects/${project.id}`}
                    className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50"
                  >
                    <span className="truncate text-sm font-medium text-slate-900">{project.name}</span>
                    <span className="shrink-0 text-xs text-slate-500">{formatDate(project.created_at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
