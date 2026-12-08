// チャットの 1 行（名前の丸 ＋ 名前 ＋ 本文）
import type { Msg } from "../data";
import { AVATAR_STYLE } from "../data";

export const ChatRow: React.FC<{ msg: Msg; highlight?: boolean; size?: number }> = ({ msg, highlight, size = 26 }) => (
  <div
    className={`flex items-start gap-4 rounded-lg px-4 py-3 ${highlight ? "bg-amber-50 ring-4 ring-amber-400" : ""}`}
  >
    <span
      className={`flex shrink-0 items-center justify-center rounded-full font-bold ${AVATAR_STYLE[msg.who] ?? "bg-slate-100"}`}
      style={{ width: size * 1.9, height: size * 1.9, fontSize: size * 0.85 }}
    >
      {msg.who[0]}
    </span>
    <div>
      <div className="font-bold text-slate-500" style={{ fontSize: size * 0.72 }}>
        {msg.who}
      </div>
      <div className="text-slate-900" style={{ fontSize: size, lineHeight: 1.5 }}>
        {msg.text}
      </div>
    </div>
  </div>
);
