// 字幕：画面の下に白いカードで 1〜2 行。色の反転（黒地に白文字）は使わない
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";

export const Caption: React.FC<{ lines: string[]; startFrame?: number }> = ({ lines, startFrame = 6 }) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const opacity = interpolate(
    frame,
    [startFrame, startFrame + 10, durationInFrames - 10, durationInFrames],
    [0, 1, 1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  const y = interpolate(frame, [startFrame, startFrame + 12], [16, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  return (
    <div className="absolute inset-x-0 bottom-8 flex justify-center" style={{ opacity, transform: `translateY(${y}px)` }}>
      <div
        className="rounded-2xl border border-slate-200 bg-white px-12 py-4 text-center shadow-lg"
        style={{ maxWidth: 1600 }}
      >
        {lines.map((line) => (
          <div key={line} className="font-bold text-slate-900" style={{ fontSize: 44, lineHeight: 1.4 }}>
            {line}
          </div>
        ))}
      </div>
    </div>
  );
};
