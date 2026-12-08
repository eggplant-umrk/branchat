"use client";

import "./globals.css";
import { useEffect } from "react";
import { Logo } from "@/components/site/Logo";

// ルートのレイアウトごと落ちたときの日本語の画面。レイアウトの代わりになるので html と body を自分で持つ。
// metadata は使えないため、React の <title> で題を付ける。Link ではなく a を使う（アプリの部品に頼らない）。
export default function GlobalError({ error }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="ja" className="h-full antialiased">
      <body className="flex min-h-full flex-col bg-slate-50 text-slate-900">
        <title>問題が起きました | branchat</title>
        <main className="flex flex-1 items-start justify-center p-4 sm:p-6">
          <div className="mt-16 w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 text-center">
            <p className="flex justify-center">
              <Logo />
            </p>
            <h1 className="mt-4 text-lg font-semibold text-slate-900">問題が起きました</h1>
            <p className="mt-2 text-sm text-slate-500">もう一度読み込んでください。</p>
            <div className="mt-6 flex flex-col items-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
              >
                再読み込みする
              </button>
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- レイアウトが壊れたときは、ページを丸ごと読み直す方が確か */}
              <a href="/" className="text-sm text-indigo-600 hover:underline">
                トップへ戻る
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
