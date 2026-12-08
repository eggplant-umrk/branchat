// 仮の画面で使う矢印のカーソル。points の間を順に動き、clickAt のフレームで縮む
import { interpolate, useCurrentFrame } from "remotion";

type Point = { frame: number; x: number; y: number };

export const Cursor: React.FC<{ points: Point[]; clickAt?: number[] }> = ({ points, clickAt = [] }) => {
  const frame = useCurrentFrame();
  const frames = points.map((p) => p.frame);
  const opt = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
  const x = interpolate(frame, frames, points.map((p) => p.x), opt);
  const y = interpolate(frame, frames, points.map((p) => p.y), opt);
  const pressed = clickAt.some((f) => frame >= f && frame < f + 6);
  return (
    <svg
      width={40}
      height={40}
      viewBox="0 0 24 24"
      style={{ position: "absolute", left: x, top: y, transform: `scale(${pressed ? 0.8 : 1})`, zIndex: 50 }}
    >
      <path d="M4 2 L4 19 L9 14.5 L12.5 22 L15.5 20.6 L12 13.2 L18.5 13.2 Z" fill="#0f172a" stroke="#fff" strokeWidth={1.5} />
    </svg>
  );
};
