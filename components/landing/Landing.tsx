import Link from "next/link";
import { demoHref } from "@/components/demo/demoScene";
import type { DemoScene } from "@/lib/types/database";
import { Logo } from "@/components/site/Logo";
import { BranchDiagram } from "./BranchDiagram";
import { HERO_DESCRIPTION_LINES } from "./copy";

// 最初の画面（ログインしていない人向け）。1 分で「何のプロダクトか」がわかるように。
// 言葉は docs/product/glossary.md にそろえる（git の言葉は図にも出さない）。
// ログインしている人は proxy がプロジェクト一覧へ回すので、ここには来ない。

const STEPS = [
  {
    title: "話し合う",
    body: "議題ごとに「話し合い」を分けて、チャットのように書きます。会議の議事録を貼るだけでもかまいません。",
  },
  {
    title: "Gemini が下書きする",
    body: "話し合いの中から「決定」「やること」「保留」を AI が拾い出し、決まったことの下書きを作ります。",
  },
  {
    title: "確かめて押す",
    body: "人は中身を確かめて「反映する」を押すだけ。決まったことの一覧に載り、どの話し合いで決まったかも残ります。",
  },
] as const;

const SAMPLE_ITEMS = [
  { kind: "決定", title: "A 社への値引きは 5% まで", note: "先週の打ち合わせで決定", tone: "bg-indigo-50 text-indigo-700" },
  { kind: "やること", title: "A 社に見積書を送る", note: "期日 今週の金曜・番の人 田中", tone: "bg-emerald-50 text-emerald-700" },
  { kind: "保留", title: "保守の料金は月額か年額か", note: "見直す日 来週の火曜・経理の確認待ち", tone: "bg-amber-50 text-amber-700" },
] as const;

/**
 * こんな場面で（場面・困りごと・branchat でどう変わるか）。
 * カードの「この場面で試す」で、その場面の見本が入ったデモに入る（/demo?scene=...）。場面を選ぶ別の画面は作らない
 */
const SCENES: readonly { id: DemoScene; short: string; scene: string; trouble: string; change: string }[] = [
  {
    id: "sales",
    short: "営業",
    scene: "営業チームの商談",
    trouble: "「A 社への値引きは 5% まで」を、誰がいつ決めたか分からず「言った・言わない」になる。",
    change: "話し合いから決まったことを一覧に残し、決めた話し合いまで 1 回でたどれる。",
  },
  {
    id: "pta",
    short: "PTA",
    scene: "PTA・自治会・サークルの役員会",
    trouble: "毎年人が入れ替わり、「去年は何を決めたっけ？」が消えてしまう。",
    change: "決まったことと、その理由の話し合いが残るので、次の人にそのまま引き継げる。",
  },
  {
    id: "dev",
    short: "開発者",
    scene: "AI を何体も並べて開発する人",
    trouble: "決まったことがあちこちのチャットに散らばり、どれが最新か分からなくなる。",
    change: "決まったことは 1 つの一覧だけ。変わった記録もいつ・どこでが残る。",
  },
];

export function Landing() {
  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-slate-50 text-slate-900">
      <header className="flex h-14 items-center justify-between border-b border-slate-200 bg-white px-4">
        <Logo />
        <Link href="/login" className="text-sm text-slate-500 hover:text-slate-900 hover:underline">
          ログイン
        </Link>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 space-y-12 px-4 py-10 sm:py-14">
        {/* いちばん伝えたいこと */}
        <section className="space-y-5 text-center">
          <div className="space-y-2">
            {/* 何の代わりに使えるか（比べる言葉として名前を 1 回出すだけ）。狭い幅では「、」のあとで折り返す */}
            <p data-testid="hero-lead" className="text-sm text-slate-500">
              <span className="inline-block">Slack の代わりに使える、</span>
              <span className="inline-block">チーム向けのチャット</span>
            </p>
            <h1 className="text-3xl font-bold leading-tight sm:text-4xl">
              決まったことが、
              <br className="sm:hidden" />
              流れて消えない。
            </h1>
          </div>
          <p
            data-testid="hero-description"
            className="mx-auto max-w-3xl text-base leading-relaxed text-slate-600 sm:text-lg"
          >
            {HERO_DESCRIPTION_LINES[0]}
            <br className="hidden sm:inline" />
            {HERO_DESCRIPTION_LINES[1]}
          </p>
          <div className="flex flex-col items-center gap-3">
            <Link
              href="/demo"
              className="rounded-md bg-indigo-600 px-8 py-3 text-base font-bold text-white shadow-sm hover:bg-indigo-700"
            >
              デモで入る
            </Link>
            {/* 場面を選んで入る小さなボタン（行き先は下の「この場面で試す」と同じ）。
                主ボタンは営業の場面なので、PTA・開発者の場面を 3 画面下まで探さなくてよいように（第8周 G2） */}
            <nav aria-label="場面を選んでデモに入る" className="flex flex-wrap items-center justify-center gap-2">
              <span className="text-sm text-slate-500">場面を選ぶ：</span>
              {SCENES.map((c) => (
                <Link
                  key={c.id}
                  href={demoHref(c.id)}
                  data-testid={`hero-scene-${c.id}`}
                  className="flex h-11 items-center rounded-full border border-indigo-200 bg-white px-4 text-sm font-medium text-indigo-700 hover:bg-indigo-50 sm:h-9"
                >
                  {c.short}
                  <span className="sr-only">（{c.scene}）の見本で試す</span>
                </Link>
              ))}
            </nav>
            {/* 狭い幅では「。」のあとで折り返す（「消えま／す」と途中で切れないように） */}
            <p data-testid="hero-no-signup" className="text-xs text-slate-500">
              <span className="inline-block">登録はいりません。</span>
              <span className="inline-block">見本のデータで試せます（24 時間で消えます）。</span>
            </p>
          </div>
        </section>

        {/* 1 枚の図：話し合いが枝分かれして、確かめてから決まったことに戻る。
            最初の画面で見えるように「デモで入る」のすぐ下に置く（第8周 F10） */}
        <BranchDiagram />

        {/* こんな場面で（カードごとに、その場面の見本でデモに入れる） */}
        <section aria-labelledby="scenes" className="space-y-3">
          <h2 id="scenes" className="text-center text-lg font-bold">
            こんな場面で
          </h2>
          <ul className="grid gap-3 sm:grid-cols-3">
            {SCENES.map((c) => (
              <li key={c.id} className="flex flex-col rounded-lg border border-slate-200 bg-white p-4">
                <p className="font-bold text-slate-900">{c.scene}</p>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{c.trouble}</p>
                <p className="mt-2 text-sm leading-relaxed text-slate-900">
                  <span className="font-medium text-indigo-700">branchat なら：</span>
                  {c.change}
                </p>
                <Link
                  href={demoHref(c.id)}
                  data-testid={`scene-try-${c.id}`}
                  className="mt-auto self-start pt-3 text-sm font-medium text-indigo-700 hover:text-indigo-800 hover:underline"
                >
                  この場面で試す<span className="sr-only">（{c.scene}）</span>
                  <span aria-hidden="true"> →</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        {/* 図：話し合い → 下書き → 決まったこと */}
        <section aria-labelledby="how" className="space-y-4">
          <h2 id="how" className="text-center text-lg font-bold">
            使い方は 3 つだけ
          </h2>
          <ol className="grid gap-3 sm:grid-cols-3">
            {STEPS.map((step, i) => (
              <li key={step.title} className="relative rounded-lg border border-slate-200 bg-white p-4">
                <div className="mb-2 flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-600 text-sm font-bold text-white">
                    {i + 1}
                  </span>
                  <span className="font-bold">{step.title}</span>
                </div>
                <p className="text-sm leading-relaxed text-slate-600">{step.body}</p>
                {i < STEPS.length - 1 && (
                  <span
                    aria-hidden="true"
                    className="absolute -bottom-3 left-1/2 z-10 -translate-x-1/2 text-lg text-slate-400 sm:-right-3 sm:bottom-auto sm:left-auto sm:top-1/2 sm:-translate-y-1/2 sm:translate-x-0"
                  >
                    <span className="sm:hidden">↓</span>
                    <span className="hidden sm:inline">→</span>
                  </span>
                )}
              </li>
            ))}
          </ol>
        </section>

        {/* できあがりの見本 */}
        <section aria-labelledby="sample" className="grid items-start gap-6 sm:grid-cols-2">
          <div className="space-y-3">
            <h2 id="sample" className="text-lg font-bold">
              こんな一覧ができます
            </h2>
            <p className="text-sm leading-relaxed text-slate-600">
              決まったことは「決定」「やること」「保留」に分かれて並びます。だれの番か、いつ見直すかもひと目でわかります。
              変わったときは記録が残るので、あとから「いつ・どこで決まったか」をたどれます。
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <p className="mb-3 text-sm font-bold">決まったこと</p>
            <ul className="space-y-2">
              {SAMPLE_ITEMS.map((item) => (
                <li key={item.title} className="flex items-start gap-2 rounded-md border border-slate-100 p-2">
                  <span className={`shrink-0 rounded px-1.5 py-0.5 text-xs font-bold ${item.tone}`}>{item.kind}</span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{item.title}</span>
                    <span className="block text-xs text-slate-500">{item.note}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="flex flex-col items-center gap-3 pb-4 text-center">
          <p className="text-sm text-slate-600">見本のプロジェクトで、AI の下書きと「反映する」を試せます。</p>
          <Link
            href="/demo"
            className="rounded-md bg-indigo-600 px-8 py-3 text-base font-bold text-white shadow-sm hover:bg-indigo-700"
          >
            デモで入る
          </Link>
          <Link href="/login" className="text-sm text-slate-500 hover:text-slate-900 hover:underline">
            アカウントをお持ちの方はログイン
          </Link>
        </section>
      </main>
    </div>
  );
}
