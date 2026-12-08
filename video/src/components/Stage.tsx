// 場面の土台：背景 slate-50。上に中身（top から）、下に字幕（中身とは重ならない）
import type { ReactNode } from "react";
import { AbsoluteFill } from "remotion";
import { Caption } from "./Caption";

export const Stage: React.FC<{ children: ReactNode; caption?: string[]; top?: number; overlay?: ReactNode }> = ({
  children,
  caption,
  top = 30,
  overlay,
}) => (
  <AbsoluteFill className="bg-slate-50">
    <div className="absolute inset-x-0 flex justify-center" style={{ top }}>
      {children}
    </div>
    {overlay}
    {caption && <Caption lines={caption} />}
  </AbsoluteFill>
);
