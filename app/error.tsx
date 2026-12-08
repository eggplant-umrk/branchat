"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Logo } from "@/components/site/Logo";

// 画面で問題が起きたときの日本語の画面（Next.js の既定の英語の画面の代わり）。
// エラーの中身は画面に出さない（本番では中身が伏せられ、出しても使う人には分からないため）。
export default function ErrorPage({ error }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex flex-1 flex-col bg-slate-50 text-slate-900">
      <header className="flex h-14 items-center border-b border-slate-200 bg-white px-4">
        <Link href="/" prefetch={false} className="flex items-center rounded hover:opacity-80">
          <Logo />
        </Link>
      </header>
      <main className="flex flex-1 items-start justify-center p-4 sm:p-6">
        <div className="mt-10 w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 text-center">
          <h1 className="text-lg font-semibold text-slate-900">問題が起きました</h1>
          <p className="mt-2 text-sm text-slate-500">もう一度読み込んでください。</p>
          <div className="mt-6 flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              再読み込みする
            </button>
            <Link href="/" prefetch={false} className="text-sm text-indigo-600 hover:underline">
              トップへ戻る
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
