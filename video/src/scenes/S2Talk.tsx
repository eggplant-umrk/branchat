// 場面 2（9 秒）：branchat では、議題ごとに「話し合い」を分けて書く
import { interpolate, useCurrentFrame } from "remotion";
import { APP_URL_BASE, AppHeader, BrowserFrame } from "../components/AppFrame";
import { ChatRow } from "../components/Chat";
import { Stage } from "../components/Stage";
import { BRANCH, PROJECT, TALK_MESSAGES } from "../data";

/** 話し合いの画面（場面 2 と 3 で使う）。visibleCount まで出す */
export const TalkScreen: React.FC<{ visibleFrom?: (i: number) => number; right?: React.ReactNode }> = ({
  visibleFrom,
  right,
}) => {
  const frame = useCurrentFrame();
  return (
    <div className="flex h-full flex-col bg-slate-50">
      <AppHeader crumbs={["branchat", PROJECT, BRANCH]} />
      <div className="flex flex-1 gap-6 p-6">
        <div className="flex flex-1 flex-col rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center gap-3 border-b border-slate-200 px-6 py-4">
            <span className="font-bold text-slate-900" style={{ fontSize: 26 }}>
              話し合い：{BRANCH}
            </span>
            <span className="rounded-full bg-indigo-50 px-3 py-0.5 text-indigo-700" style={{ fontSize: 18 }}>
              話し合い中
            </span>
          </div>
          <div className="flex-1 px-4 py-2">
            {TALK_MESSAGES.map((m, i) => {
              const start = visibleFrom ? visibleFrom(i) : -100;
              const o = interpolate(frame, [start, start + 8], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
              const y = interpolate(frame, [start, start + 8], [12, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
              return (
                <div key={i} style={{ opacity: o, transform: `translateY(${y}px)` }}>
                  <ChatRow msg={m} size={23} />
                </div>
              );
            })}
          </div>
          <div className="m-4 rounded-md border border-slate-300 px-4 py-3 text-slate-400" style={{ fontSize: 20 }}>
            メッセージを書く…
          </div>
        </div>
        {right}
      </div>
    </div>
  );
};

export const S2Talk: React.FC = () => (
  <Stage caption={["議題ごとに「話し合い」を分けて、", "チャットのように書くだけ。"]}>
    <BrowserFrame url={`${APP_URL_BASE}/projects/…/branches/…`}>
      <TalkScreen visibleFrom={(i) => 20 + i * 42} />
    </BrowserFrame>
  </Stage>
);
