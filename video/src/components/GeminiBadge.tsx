// 「AI：Gemini」をはっきり見せる札（場面 3 で常に出す）
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

export const GeminiBadge: React.FC<{ delay?: number }> = ({ delay = 0 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame: frame - delay, fps, config: { damping: 14 } });
  const opacity = interpolate(frame - delay, [0, 8], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <div
      className="flex items-center gap-4 rounded-full border-4 border-indigo-600 bg-white px-9 py-3 shadow-xl"
      style={{ opacity, transform: `scale(${0.8 + 0.2 * pop})` }}
    >
      <span className="text-slate-500" style={{ fontSize: 34 }}>
        AI：
      </span>
      <span className="font-bold text-indigo-600" style={{ fontSize: 48, letterSpacing: 1 }}>
        Gemini
      </span>
    </div>
  );
};
