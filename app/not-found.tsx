import Link from "next/link";
import { Logo } from "@/components/site/Logo";

// 無いページを開いたときの画面（Next.js の既定の英語の画面の代わり）
export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 text-slate-900">
      <header className="flex h-14 items-center border-b border-slate-200 bg-white px-4">
        <Link href="/projects" className="flex items-center rounded hover:opacity-80">
          <Logo />
        </Link>
      </header>
      <main className="flex flex-1 items-start justify-center p-4 sm:p-6">
        <div className="mt-10 w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 text-center">
          <h1 className="text-lg font-semibold text-slate-900">ページが見つかりません</h1>
          <p className="mt-2 text-sm text-slate-500">
            アドレスが違うか、ページが無くなった可能性があります。
          </p>
          <Link
            href="/projects"
            className="mt-6 inline-block rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            プロジェクト一覧へ戻る
          </Link>
        </div>
      </main>
    </div>
  );
}
