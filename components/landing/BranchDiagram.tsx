// トップの 1 枚の図：話し合いが枝分かれして、確かめてから「決まったこと」（本流）に戻る。
// 文字は非エンジニアの言葉（docs/product/glossary.md）だけ。git の言葉は出さない（添え字・読み上げの文も）。
// 外の画像は使わず、SVG を手で書く。PC は横長、スマホ（幅 640 未満）は縦長の図に切り替える（字が小さくならないように）

const BIG = "fill-slate-900 text-[15px] font-bold";
const LINE_MAIN = "stroke-slate-400";
const LINE_BRANCH = "stroke-indigo-400";

/** 横長（PC） */
function WideDiagram() {
  return (
    <svg
      viewBox="0 0 720 240"
      role="img"
      aria-labelledby="branch-diagram-title-wide"
      className="hidden h-auto w-full sm:block"
      data-testid="branch-diagram-wide"
    >
      <title id="branch-diagram-title-wide">
        話し合いは決まったことから枝分かれして進み、反映のお願いを確かめてから決まったことに戻る図
      </title>
      <defs>
        <marker id="bd-arrow-wide" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto">
          <path d="M0,0 L10,5 L0,10 z" className="fill-indigo-500" />
        </marker>
      </defs>

      {/* 本流：決まったこと */}
      <line x1="30" y1="185" x2="700" y2="185" strokeWidth="6" strokeLinecap="round" className={LINE_MAIN} />
      <circle cx="60" cy="185" r="8" className="fill-white stroke-slate-500" strokeWidth="3" />
      <text x="30" y="222" className={BIG}>
        決まったこと
      </text>

      {/* 枝：話し合い */}
      <path d="M110,185 C150,185 150,80 200,80 L440,80" fill="none" strokeWidth="4" className={LINE_BRANCH} />
      {[240, 300, 360].map((x) => (
        <circle key={x} cx={x} cy="80" r="7" className="fill-white stroke-indigo-500" strokeWidth="3" />
      ))}
      <text x="240" y="44" className={BIG}>
        話し合い
      </text>

      {/* 反映のお願い */}
      <rect x="440" y="58" width="128" height="44" rx="8" className="fill-indigo-50 stroke-indigo-500" strokeWidth="2" />
      <text x="504" y="85" textAnchor="middle" className="fill-indigo-800 text-[14px] font-bold">
        反映のお願い
      </text>

      {/* 確かめて反映して、本流に戻る */}
      <path
        d="M568,80 C620,80 630,150 640,176"
        fill="none"
        strokeWidth="4"
        className={LINE_BRANCH}
        markerEnd="url(#bd-arrow-wide)"
      />
      <circle cx="645" cy="185" r="9" className="fill-indigo-600" />
      <text x="590" y="164" textAnchor="end" className={BIG}>
        確かめて反映
      </text>
      <text x="645" y="222" textAnchor="middle" className="fill-indigo-700 text-[12px] font-bold">
        一覧に載る
      </text>
    </svg>
  );
}

/** 縦長（スマホ） */
function NarrowDiagram() {
  return (
    <svg
      viewBox="0 0 320 430"
      role="img"
      aria-labelledby="branch-diagram-title-narrow"
      className="mx-auto block h-auto w-full max-w-[320px] sm:hidden"
      data-testid="branch-diagram-narrow"
    >
      <title id="branch-diagram-title-narrow">
        話し合いは決まったことから枝分かれして進み、反映のお願いを確かめてから決まったことに戻る図
      </title>
      <defs>
        <marker id="bd-arrow-narrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto">
          <path d="M0,0 L10,5 L0,10 z" className="fill-indigo-500" />
        </marker>
      </defs>

      {/* 本流：決まったこと */}
      <line x1="40" y1="40" x2="40" y2="415" strokeWidth="6" strokeLinecap="round" className={LINE_MAIN} />
      <circle cx="40" cy="40" r="8" className="fill-white stroke-slate-500" strokeWidth="3" />
      <text x="58" y="45" className={BIG}>
        決まったこと
      </text>

      {/* 枝：話し合い */}
      <path d="M40,80 C40,120 130,110 130,150 L130,262" fill="none" strokeWidth="4" className={LINE_BRANCH} />
      {[170, 200, 230].map((y) => (
        <circle key={y} cx="130" cy={y} r="7" className="fill-white stroke-indigo-500" strokeWidth="3" />
      ))}
      <text x="152" y="205" className={BIG}>
        話し合い
      </text>

      {/* 反映のお願い */}
      <rect x="66" y="262" width="128" height="40" rx="8" className="fill-indigo-50 stroke-indigo-500" strokeWidth="2" />
      <text x="130" y="287" textAnchor="middle" className="fill-indigo-800 text-[14px] font-bold">
        反映のお願い
      </text>

      {/* 確かめて反映して、本流に戻る */}
      <path
        d="M130,302 C130,345 60,340 48,368"
        fill="none"
        strokeWidth="4"
        className={LINE_BRANCH}
        markerEnd="url(#bd-arrow-narrow)"
      />
      <circle cx="40" cy="380" r="9" className="fill-indigo-600" />
      <text x="128" y="352" className={BIG}>
        確かめて反映
      </text>
      <text x="58" y="400" className="fill-indigo-700 text-[12px] font-bold">
        一覧に載る
      </text>
    </svg>
  );
}

export function BranchDiagram() {
  return (
    <section aria-labelledby="branch-diagram" className="space-y-3" data-testid="landing-branch-diagram">
      <h2 id="branch-diagram" className="text-center text-lg font-bold">
        話し合いは枝分かれ、決まったことは 1 本
      </h2>
      <div className="rounded-lg border border-slate-200 bg-white p-4 sm:p-6">
        <WideDiagram />
        <NarrowDiagram />
        <p className="mt-3 text-center text-sm leading-relaxed text-slate-600">
          議題ごとに話し合いを分けて進め、決まったことには、だれかが確かめてから入れます。
        </p>
        <p className="mt-3 text-center text-sm font-medium text-slate-900">
          <span className="text-indigo-700">branchat</span> ＝ <span className="inline-block">branch（枝分かれ）</span>
          <span className="inline-block">＋ chat（話し合い）</span>
        </p>
      </div>
    </section>
  );
}
