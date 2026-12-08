// 場面 6（9 秒）：だれでも使える。git の言葉を、ふだんの言葉に言い換えている
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { Stage } from "../components/Stage";

const PAIRS = [
  { from: "ブランチ", to: "話し合い" },
  { from: "マージ", to: "反映する" },
  { from: "プルリクエスト", to: "反映のお願い" },
];

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

export const S6Words: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <Stage caption={["git を知らない人でも、", "ふだんの言葉で使える。"]}>
      <div className="flex flex-col items-center" style={{ paddingTop: 70 }}>
        <div className="font-bold text-slate-900" style={{ fontSize: 56 }}>
          むずかしい言葉は、使いません
        </div>
        <div className="mt-14 flex flex-col gap-8">
          {PAIRS.map((p, i) => {
            const start = 25 + i * 40;
            const o = interpolate(frame, [start, start + 10], [0, 1], clamp);
            const swap = spring({ frame: frame - start - 18, fps, config: { damping: 16 } });
            return (
              <div
                key={p.from}
                className="flex items-center gap-10 rounded-2xl border border-slate-200 bg-white px-12 py-6 shadow-sm"
                style={{ opacity: o, width: 1240 }}
              >
                <span
                  className="text-right text-slate-400"
                  style={{ fontSize: 48, width: 420, textDecoration: swap > 0.5 ? "line-through" : "none" }}
                >
                  {p.from}
                </span>
                <span className="text-slate-300" style={{ fontSize: 48 }}>
                  →
                </span>
                <span
                  className="font-bold text-indigo-600"
                  style={{ fontSize: 60, opacity: swap, transform: `translateX(${(1 - swap) * -24}px)` }}
                >
                  {p.to}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </Stage>
  );
};
