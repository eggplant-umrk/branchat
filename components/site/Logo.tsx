// branchat のロゴ（案 B：吹き出しの中で話が枝分かれするマーク＋文字 branchat）
// 元の絵は docs/product/logo/b-mark.svg・b-full-outlined.svg
// textClassName で文字の出し方を変えられる（例："hidden sm:inline" で狭い幅はマークだけ）

type Props = {
  /** マークの大きさ（px）。ヘッダーは 22 前後 */
  size?: number;
  /** 文字に足すクラス。狭い幅で文字を隠すときは "hidden sm:inline" */
  textClassName?: string;
  /** 外側に足すクラス */
  className?: string;
};

export function LogoMark({ size = 22, className }: { size?: number; className?: string }) {
  return (
    <svg
      viewBox="4 4 56 56"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path
        d="M16 6h32a10 10 0 0 1 10 10v22a10 10 0 0 1-10 10H26l-12 10v-10.6A10 10 0 0 1 6 38V16A10 10 0 0 1 16 6z"
        fill="#4f46e5"
      />
      <path d="M15 34H49" stroke="#fff" strokeWidth={6} strokeLinecap="round" fill="none" />
      <path d="M22 34C28 34 30 19 44 18" stroke="#fff" strokeWidth={6} strokeLinecap="round" fill="none" />
    </svg>
  );
}

export function Logo({ size = 22, textClassName = "", className = "" }: Props) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 ${className}`}>
      <LogoMark size={size} className="shrink-0" />
      <span className={`font-bold tracking-tight text-slate-900 ${textClassName}`}>
        bran<span className="text-indigo-600">ch</span>at
      </span>
      {/* 文字を隠したときも読み上げで名前が分かるように */}
      {textClassName.includes("hidden") && <span className="sr-only sm:hidden">branchat</span>}
    </span>
  );
}
