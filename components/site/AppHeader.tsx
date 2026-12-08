"use client";

// 画面の上の帯（ヘッダー）の共通の形。左にパンくず、右に <UserMenu />。
// 狭い画面（幅 640 未満）では 2 行にする（第8周：スマホで題名が「秋」「反」と 1 文字に切れ、いまどこか分からなかった）
// - 1 行目：ロゴのマークと、右に押す所（視点の切り替え・使い方・メニュー・ログアウト）
// - 2 行目：1 つ上の画面への「‹」と、いまの画面の名前（読める幅で出す）
// - 3 行目（デモで視点の切り替えが出るときだけ）：視点の説明の一行を小さく（第8周 F12。広い画面でもヘッダーの下に出す）
// 広い画面では今までどおり 1 行（ロゴ / プロジェクト名 / … のパンくず）

import Link from "next/link";
import type { ReactNode } from "react";
import { UserMenu } from "@/components/auth/UserMenu";
import { PerspectiveSummaryLine } from "@/components/demo/PerspectiveSwitch";
import { Logo, LogoMark } from "./Logo";

type Props = {
  /** 広い画面のパンくずの、ロゴより後ろ（<li> を並べる） */
  crumbs?: ReactNode;
  /** 狭い画面の 2 行目に出す、いまの画面の名前（null なら 2 行目を出さない） */
  current: string | null;
  /** 狭い画面の 2 行目の「‹」で戻る先（1 つ上の画面） */
  back?: { href: string; label: string } | null;
};

export function AppHeader({ crumbs, current, back }: Props) {
  return (
    <header className="shrink-0 border-b border-slate-200 bg-white px-4" data-testid="app-header">
      {/* 幅 320 以下や文字を大きくした設定では、右側の部品が折り返して 2 段になる（高さは最小だけ決める） */}
      <div className="flex min-h-12 items-center justify-between gap-2 py-px sm:h-14 sm:gap-3 sm:py-0">
        <nav aria-label="パンくずリスト" className="hidden min-w-0 flex-1 overflow-hidden sm:block">
          <ol className="flex min-w-0 items-center gap-2 text-sm">
            <li className="shrink-0">
              <Link href="/projects" className="flex items-center rounded hover:opacity-80">
                <Logo />
              </Link>
            </li>
            {crumbs}
          </ol>
        </nav>
        <Link
          href="/projects"
          aria-label="branchat（プロジェクトの一覧へ）"
          className="flex h-11 shrink-0 items-center rounded hover:opacity-80 sm:hidden"
        >
          <LogoMark size={24} />
        </Link>
        <div className="min-w-0 sm:shrink-0">
          <UserMenu />
        </div>
      </div>
      {current !== null && (
        <nav aria-label="パンくずリスト" className={`${back ? "-mt-1" : "mt-0.5"} flex min-w-0 items-center gap-1 pb-1.5 sm:hidden`}>
          {back && (
            <Link
              href={back.href}
              aria-label={`${back.label}へ戻る`}
              title={`${back.label}へ戻る`}
              className="-ml-2 flex h-9 w-8 shrink-0 items-center justify-center rounded text-xl leading-none text-slate-500 hover:text-indigo-700"
            >
              ‹
            </Link>
          )}
          <span
            aria-current="page"
            data-testid="header-current"
            className="min-w-0 truncate text-base font-medium text-slate-900"
          >
            {current}
          </span>
        </nav>
      )}
      {/* 視点の説明の一行（デモで視点の切り替えが出るとき。PC・スマホとも。第8周 F12） */}
      <PerspectiveSummaryLine />
    </header>
  );
}

/** 広い画面のパンくずの区切り（/） */
export function CrumbSep() {
  return (
    <li aria-hidden className="text-slate-400">
      /
    </li>
  );
}
