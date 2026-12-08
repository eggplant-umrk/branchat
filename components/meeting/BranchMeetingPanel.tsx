"use client";

// 担当J：議事録から来たブランチの画面に置く「論点と候補を出す」。開いたときだけ main 項目を読む

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { toJapaneseError } from "@/lib/supabase/hooks";
import type { MainItem } from "@/lib/types/database";
import { BRANCH_CLOSED_MESSAGE } from "./addCandidatesToDraft";
import { MeetingCandidatesToDraft } from "./MeetingCandidatesToDraft";

type Props = {
  projectId: string;
  branchId: string;
  /** マージ済み・クローズのブランチか。true なら AI のボタンを止め、入れられないことを最初から出す */
  closed?: boolean;
};

type ItemsState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; items: Pick<MainItem, "id" | "kind" | "title">[] };

export function BranchMeetingPanel({ projectId, branchId, closed = false }: Props) {
  const [open, setOpen] = useState(false);
  // 一度開いたら、閉じても中身（AI の結果）は残す。閉じて開き直すだけで AI をもう一度使わないように
  const [opened, setOpened] = useState(false);

  return (
    <div className="shrink-0 border-b border-slate-200 bg-slate-50">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          setOpened(true);
        }}
        aria-expanded={open}
        className="flex w-full items-center justify-between px-4 py-2 text-left text-sm text-slate-900 hover:bg-slate-100"
      >
        <span className="font-medium">議事録の論点と候補を出す</span>
        <span className="text-xs text-slate-500">{open ? "閉じる" : "開く"}</span>
      </button>
      {opened && (
        // 下の余白は内側に置く（スクロールする箱の padding だと、下に固定した「入れる」の帯の下に隙間ができるため）
        <div hidden={!open} className="max-h-[50dvh] overflow-y-auto px-4">
          <div className="pb-4">
            {closed ? <ClosedBody /> : <PanelBody projectId={projectId} branchId={branchId} />}
          </div>
        </div>
      )}
    </div>
  );
}

/** マージ済み・クローズのとき：AI を使わない（main 項目も読まない）。ボタンは押せないまま見せる */
function ClosedBody() {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4 lg:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">論点と候補</h2>
        <button
          type="button"
          disabled
          className="rounded-md bg-indigo-600 px-4 py-2 text-sm text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          AI で論点と候補を出す
        </button>
      </div>
      <p role="status" className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
        {BRANCH_CLOSED_MESSAGE}
      </p>
    </section>
  );
}

function PanelBody({ projectId, branchId }: Omit<Props, "closed">) {
  const [state, setState] = useState<ItemsState>({ status: "loading" });

  useEffect(() => {
    let active = true;
    createClient()
      .from("main_items")
      .select("id, kind, title")
      .eq("project_id", projectId)
      .order("created_at", { ascending: true })
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setState({ status: "error", message: toJapaneseError(error) });
        else setState({ status: "ready", items: data ?? [] });
      });
    return () => {
      active = false;
    };
  }, [projectId]);

  if (state.status === "loading") return <p className="text-sm text-slate-500">読み込み中…</p>;
  if (state.status === "error") {
    return (
      <p role="alert" className="text-sm text-red-600">
        {state.message}
      </p>
    );
  }
  return <MeetingCandidatesToDraft projectId={projectId} branchId={branchId} mainItems={state.items} />;
}
