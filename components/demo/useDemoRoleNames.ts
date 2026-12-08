"use client";

// デモの場面での役割の名前（第8周 F8）。営業のデモなら { member: "営業", owner: "PM" }、PTA なら役員・会長。
// デモで視点の切り替えがある人だけ返す（ふつうのアカウント・個人開発者のデモは null で、画面は今の「管理する人」のまま）。
// ブラウザに覚えた 2 つのセッションから読むので、描画のあと（useEffect）で読む。

import { useEffect, useState } from "react";
import { useUser } from "@/lib/supabase/hooks";
import { currentPerspective, perspectiveLabels, type Perspective } from "./demoPerspective";
import { readDemoSessions } from "./demoSessions";

export function useDemoRoleNames(): Record<Perspective, string> | null {
  const user = useUser();
  const userId = user?.id ?? null;
  const [names, setNames] = useState<Record<Perspective, string> | null>(null);
  useEffect(() => {
    const sessions = readDemoSessions();
    const labels = currentPerspective(sessions, userId) ? perspectiveLabels(sessions.scene) : null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- ブラウザに覚えた値は描画のあとでしか読めない
    setNames(labels);
  }, [userId]);
  return names;
}
