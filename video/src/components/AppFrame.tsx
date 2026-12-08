// アプリの画面の外枠（ブラウザの枠 ＋ branchat のヘッダー）。仮の画面と録画の両方で使う
import type { ReactNode } from "react";

export const BrowserFrame: React.FC<{
  url: string;
  children: ReactNode;
  width?: number;
  height?: number;
}> = ({ url, children, width = 1640, height = 800 }) => (
  <div
    className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
    style={{ width, height, display: "flex", flexDirection: "column" }}
  >
    <div className="flex items-center gap-3 border-b border-slate-200 bg-slate-100 px-5" style={{ height: 44 }}>
      <div className="flex gap-2">
        <span className="h-3.5 w-3.5 rounded-full bg-slate-300" />
        <span className="h-3.5 w-3.5 rounded-full bg-slate-300" />
        <span className="h-3.5 w-3.5 rounded-full bg-slate-300" />
      </div>
      <div className="ml-4 flex-1 rounded-md bg-white px-4 py-1 text-slate-500" style={{ fontSize: 18 }}>
        {url}
      </div>
    </div>
    <div className="relative flex-1 overflow-hidden">{children}</div>
  </div>
);

/** branchat のヘッダー：左にパンくず、右に表示名（UserMenu の見た目） */
export const AppHeader: React.FC<{ crumbs: string[] }> = ({ crumbs }) => (
  <div className="flex items-center justify-between border-b border-slate-200 bg-white px-8" style={{ height: 72 }}>
    <div className="flex items-center gap-3" style={{ fontSize: 24 }}>
      {crumbs.map((c, i) => (
        <span key={c} className="flex items-center gap-3">
          {i > 0 && <span className="text-slate-300">/</span>}
          <span className={i === 0 ? "font-bold text-indigo-600" : i === crumbs.length - 1 ? "font-bold text-slate-900" : "text-slate-500"}>
            {c}
          </span>
        </span>
      ))}
    </div>
    <div className="flex items-center gap-3 text-slate-500" style={{ fontSize: 20 }}>
      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-100 font-bold text-indigo-600">佐</span>
      佐藤
    </div>
  </div>
);

export const APP_URL_BASE = "branchat.lolipop-now.app";
