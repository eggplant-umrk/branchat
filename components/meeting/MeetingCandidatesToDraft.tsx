"use client";

// 担当J：議事録の論点と候補を出し、選んだ候補をマージ依頼の下書きに入れる（ブランチ画面と取り込み直後の画面で使う）

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { DraftItem } from "@/lib/ai/contracts";
import type { MainItem } from "@/lib/types/database";
import { MeetingCandidates } from "./MeetingCandidates";
import {
  BRANCH_CLOSED_MESSAGE,
  OPEN_REQUEST_MESSAGE,
  addCandidatesToDraft,
  readDraftTarget,
} from "./addCandidatesToDraft";

/** レビュー待ちがあるときに、先に出しておく注意（ボタンは止めない。押したときに毎回確かめ直す） */
const OPEN_REQUEST_NOTICE =
  "この話し合いには、確かめ待ちの反映のお願いがあります。いま入れようとしても入りません（押したときに確かめ直します）。";

type Props = {
  projectId: string;
  branchId: string;
  mainItems: Pick<MainItem, "id" | "kind" | "title">[];
};

type Notice = { kind: "error" | "info"; message: string; showLink: boolean } | null;

export function MeetingCandidatesToDraft({ projectId, branchId, mainItems }: Props) {
  const router = useRouter();
  // 止めるのはマージ済み・クローズのときだけ。レビュー待ちは注意として出すだけ（レビューが終われば入れられるため）
  const [blocked, setBlocked] = useState<string | null>(null);
  const [caution, setCaution] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const mergeHref = `/projects/${projectId}/branches/${branchId}/merge`;

  // レビュー待ちのマージ依頼があれば、先に注意を出しておく（ボタンは止めない。押したときに確かめ直す）
  useEffect(() => {
    let active = true;
    readDraftTarget(branchId)
      .then((read) => {
        if (active && "target" in read) setCaution(read.target.kind === "open" ? OPEN_REQUEST_NOTICE : null);
      })
      .catch(() => {
        // 読めなくても、押したときに確かめ直す
      });
    return () => {
      active = false;
    };
  }, [branchId]);

  async function handleAdd(items: DraftItem[]) {
    setNotice(null);
    try {
      const result = await addCandidatesToDraft(projectId, branchId, items);
      if (!result.ok) {
        if (result.message === BRANCH_CLOSED_MESSAGE) setBlocked(BRANCH_CLOSED_MESSAGE);
        setCaution(result.message === OPEN_REQUEST_MESSAGE ? OPEN_REQUEST_NOTICE : null);
        setNotice({ kind: "error", message: result.message, showLink: result.message === OPEN_REQUEST_MESSAGE });
        return;
      }
      setCaution(null);
      if (result.added > 0) {
        router.push(mergeHref);
        return;
      }
      setNotice({ kind: "info", message: result.message, showLink: result.mergeRequestId !== null });
    } catch {
      setNotice({ kind: "error", message: "サーバーにつながりません。", showLink: false });
    }
  }

  return (
    <div className="space-y-2">
      <MeetingCandidates
        branchId={branchId}
        mainItems={mainItems}
        onAddToDraft={handleAdd}
        addBlockedMessage={blocked}
        addNoticeMessage={caution}
      />
      {notice && (
        <p
          role={notice.kind === "error" ? "alert" : "status"}
          className={`text-sm ${notice.kind === "error" ? "text-red-600" : "text-slate-700"}`}
        >
          {notice.message}
          {notice.showLink && (
            <Link href={mergeHref} className="ml-2 text-indigo-600 hover:text-indigo-700">
              反映のお願いを開く
            </Link>
          )}
        </p>
      )}
    </div>
  );
}
