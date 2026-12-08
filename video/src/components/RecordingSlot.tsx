// 録画をはめる枠。recordings.ts に録画が書いてあればそれを流し、無ければ仮の画面（children）を出す
import type { ReactNode } from "react";
import { OffthreadVideo, staticFile } from "remotion";
import type { RecordingSource } from "../recordings";
import { BrowserFrame } from "./AppFrame";

/** 仮の画面だと分かる小さな札を出すか（録画をはめ終えたら自然に消える） */
const SHOW_PLACEHOLDER_LABEL = true;

export const RecordingSlot: React.FC<{
  source: RecordingSource;
  url: string;
  height?: number;
  children: ReactNode;
}> = ({ source, url, height, children }) => (
  <BrowserFrame url={url} height={height}>
    {source ? (
      <OffthreadVideo
        src={staticFile(source.file)}
        startFrom={Math.round((source.startFromSec ?? 0) * 30)}
        playbackRate={source.playbackRate ?? 1}
        muted
        style={{ width: "100%", height: "100%", objectFit: "contain", background: "#f8fafc" }}
      />
    ) : (
      <>
        {children}
        {SHOW_PLACEHOLDER_LABEL && (
          <div
            className="absolute right-4 bottom-4 rounded-md border-2 border-dashed border-slate-300 bg-white/90 px-3 py-1 text-slate-500"
            style={{ fontSize: 16 }}
          >
            仮の画面（ここに録画をはめる）
          </div>
        )}
      </>
    )}
  </BrowserFrame>
);
