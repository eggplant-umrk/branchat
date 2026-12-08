// 場面 3（18 秒）：Gemini が話し合いを読んで「決まったこと」を下書きする。
// 録画（recordings.ts の draft）があればそれを流し、無ければ仮の画面を出す。「AI：Gemini」の札は常に出す
import { interpolate, useCurrentFrame } from "remotion";
import { APP_URL_BASE } from "../components/AppFrame";
import { Cursor } from "../components/Cursor";
import { GeminiBadge } from "../components/GeminiBadge";
import { RecordingSlot } from "../components/RecordingSlot";
import { Stage } from "../components/Stage";
import { DRAFT_ITEMS, KIND_STYLE } from "../data";
import { RECORDINGS } from "../recordings";
import { TalkScreen } from "./S2Talk";

const CLICK = 90;
const DONE = 260;

export const DraftPanel: React.FC = () => {
  const frame = useCurrentFrame();
  const working = frame >= CLICK && frame < DONE;
  const dots = ".".repeat(1 + (Math.floor(frame / 8) % 3));
  return (
    <div className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-5" style={{ width: 600 }}>
      <div
        className={`rounded-md py-4 text-center font-bold text-white ${working ? "bg-indigo-400" : "bg-indigo-600"}`}
        style={{ fontSize: 24 }}
      >
        {working ? `Gemini が読んでいます${dots}` : frame >= DONE ? "下書きができました" : "決まったことの下書きを作る"}
      </div>
      {working &&
        [0, 1, 2].map((i) => (
          <div key={i} className="h-20 rounded-md bg-slate-100" style={{ opacity: 0.5 + 0.5 * Math.sin(frame / 6 + i) }} />
        ))}
      {DRAFT_ITEMS.map((item, i) => {
        const start = DONE + 10 + i * 40;
        const o = interpolate(frame, [start, start + 10], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        const x = interpolate(frame, [start, start + 10], [30, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        if (frame < DONE) return null;
        return (
          <div
            key={item.text}
            className="rounded-md border border-slate-200 p-4"
            style={{ opacity: o, transform: `translateX(${x}px)` }}
          >
            <div className="flex items-center gap-3">
              <span className={`shrink-0 whitespace-nowrap rounded border px-2 py-0.5 font-bold ${KIND_STYLE[item.kind]}`} style={{ fontSize: 18 }}>
                {item.kind}
              </span>
              <span className="font-bold text-slate-900" style={{ fontSize: 22 }}>
                {item.text}
              </span>
            </div>
            <div className={`mt-2 ${frame >= 430 ? "font-bold text-indigo-600" : "text-slate-500"}`} style={{ fontSize: 17 }}>
              根拠：{item.from}
            </div>
          </div>
        );
      })}
    </div>
  );
};

export const S3Draft: React.FC = () => (
  <Stage
    top={130}
    caption={["Gemini が話し合いを読んで、", "「決まったこと」の下書きを作る。"]}
    overlay={
      <div className="absolute" style={{ top: 22, right: 140 }}>
        <GeminiBadge delay={8} />
      </div>
    }
  >
    <RecordingSlot height={730} source={RECORDINGS.draft} url={`${APP_URL_BASE}/projects/…/branches/…`}>
      <TalkScreen right={<DraftPanel />} />
      <Cursor
        points={[
          { frame: 0, x: 700, y: 560 },
          { frame: 80, x: 1330, y: 125 },
          { frame: 300, x: 1330, y: 125 },
          { frame: 380, x: 1560, y: 470 },
        ]}
        clickAt={[CLICK]}
      />
    </RecordingSlot>
  </Stage>
);
