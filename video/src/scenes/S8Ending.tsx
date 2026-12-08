// 場面 8（5 秒）：終わり。名前・URL・「Google の Gemini で動いています」
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

export const S8Ending: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame, fps, config: { damping: 15 } });
  const sub = interpolate(frame, [18, 30], [0, 1], clamp);
  const gem = interpolate(frame, [34, 46], [0, 1], clamp);
  return (
    <AbsoluteFill className="flex items-center justify-center bg-slate-50">
      <div className="flex flex-col items-center">
        <div className="font-bold text-indigo-600" style={{ fontSize: 150, transform: `scale(${0.9 + 0.1 * pop})`, opacity: pop }}>
          branchat
        </div>
        <div className="mt-2 text-slate-900" style={{ fontSize: 40, opacity: sub }}>
          話し合いから、決まったことを残す
        </div>
        <div
          className="mt-12 rounded-lg border border-slate-200 bg-white px-10 py-4 text-slate-900"
          style={{ fontSize: 44, opacity: sub }}
        >
          https://branchat.lolipop-now.app
        </div>
        <div className="mt-12 flex items-center gap-3 text-slate-500" style={{ fontSize: 34, opacity: gem }}>
          Google の
          <span className="font-bold text-indigo-600">Gemini</span>
          で動いています
        </div>
      </div>
    </AbsoluteFill>
  );
};
