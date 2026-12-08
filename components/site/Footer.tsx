"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// 全ページの下に出す小さなフッター（app/layout.tsx に置く）。
// ログインしていなくても開けるページ（/terms・/privacy・/contact）へのリンクだけを置く。
export function Footer() {
  const pathname = usePathname();
  // 話し合いの画面は画面の高さいっぱいのチャットなので、フッターを出さない（下にずれてしまうため）
  if (/^\/projects\/[^/]+\/branches\/[^/]+$/.test(pathname ?? "")) return null;
  return (
    <footer className="border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-500">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-x-4 gap-y-1">
        <span>© 2026 branchat</span>
        <Link href="/terms" className="hover:text-slate-700 hover:underline">
          利用規約
        </Link>
        <Link href="/privacy" className="hover:text-slate-700 hover:underline">
          プライバシーポリシー
        </Link>
        <Link href="/contact" className="hover:text-slate-700 hover:underline">
          問い合わせ
        </Link>
      </div>
    </footer>
  );
}
