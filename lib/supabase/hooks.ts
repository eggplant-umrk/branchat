"use client";

// 画面で共通に使うフック。担当はこれを使い、独自にセッションを読み直さない。

import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { createClient } from "./client";

/** ログイン中のユーザー。読み込み中は undefined、未ログインは null */
export function useUser(): User | null | undefined {
  const [user, setUser] = useState<User | null | undefined>(undefined);

  useEffect(() => {
    const supabase = createClient();
    let active = true;
    supabase.auth.getUser().then(({ data }) => {
      if (active) setUser(data.user ?? null);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setUser(session?.user ?? null);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  return user;
}

/** Supabase のエラーを画面に出す日本語にする（RPC のエラーコードもここで訳す） */
export function toJapaneseError(error: { message?: string } | null | undefined): string {
  const message = error?.message ?? "";
  if (message.includes("user_not_found")) return "そのメールアドレスのユーザーは見つかりません（先に登録が必要です）。";
  if (message.includes("not_owner")) return "この操作はプロジェクトの管理する人だけができます。";
  if (message.includes("not_authenticated")) return "ログインし直してください。";
  if (message.includes("state_not_allowed"))
    return "この状態には手で変えられません（反映のお願い中・反映ずみは、反映のお願いから変わります）。";
  if (message.includes("merge_request_open"))
    return "進めている反映のお願いがあるので、話し合いの状態を変えられません。先に反映のお願いを片付けてください。";
  if (message.includes("Invalid login credentials")) return "メールアドレスかパスワードが違います。";
  if (message.includes("row-level security")) return "権限がありません。";
  if (message.includes("Failed to fetch")) return "通信が切れました。つながってから、もう一度やってください。";
  return message ? `エラーが起きました：${message}` : "エラーが起きました。";
}
