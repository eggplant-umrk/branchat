import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/site/Logo";

// 利用規約・プライバシーポリシー・問い合わせのような、読むだけのページの枠。
// ログインしていない人も開くので、ヘッダーには UserMenu を置かない（ログイン中の人は "/" から一覧へ回る）。
export function StaticPage({ title, updated, children }: { title: string; updated?: string; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col bg-slate-50 text-slate-900">
      <header className="flex h-14 items-center border-b border-slate-200 bg-white px-4">
        <Link href="/" prefetch={false} className="flex items-center rounded hover:opacity-80">
          <Logo />
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <span className="text-sm text-slate-500">{title}</span>
      </header>
      <main className="flex flex-1 justify-center p-4 sm:p-6">
        <article className="w-full max-w-3xl rounded-lg border border-slate-200 bg-white p-6 text-sm leading-7 text-slate-900 sm:p-8">
          <h1 className="text-xl font-semibold">{title}</h1>
          {updated && <p className="mt-1 text-xs text-slate-500">{updated}</p>}
          <div className="mt-6 space-y-8">{children}</div>
        </article>
      </main>
    </div>
  );
}

/** 見出しつきのまとまり */
export function Section({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-base font-semibold">{heading}</h2>
      <div className="mt-2 space-y-2">{children}</div>
    </section>
  );
}

/** 箇条書き */
export function Bullets({ items }: { items: ReactNode[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}
