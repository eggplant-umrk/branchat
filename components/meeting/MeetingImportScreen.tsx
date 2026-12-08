"use client";

// 議事録の取り込みの専用画面は、プロジェクト画面の「新しい話し合い」の中の「議事録を貼る」欄にまとめた（第5周の減らす B）。
// 古いリンク（/projects/[projectId]/import）が切れないように、プロジェクト画面へ移す。

import { redirect, useParams } from "next/navigation";

export function MeetingImportScreen(): never {
  const { projectId } = useParams<{ projectId: string }>();
  redirect(`/projects/${projectId}`);
}
