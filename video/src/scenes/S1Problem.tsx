// 場面 1（10 秒）：困りごと（営業チームの商談）。
// 「A 社への値引きは 5% まで」がチャットに流れて消え、あとで「言った・言わない」になる
import { interpolate, spring, useCurrentFrame, useVideoConfig, Easing } from "remotion";
import { ChatRow } from "../components/Chat";
import { Stage } from "../components/Stage";
import { FLOW_MESSAGES } from "../data";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** 最後の「言った・言わない」の吹き出し */
const Quarrel: React.FC<{ start: number; who: string; text: string; side: "left" | "right" }> = ({
  start,
  who,
  text,
  side,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame: frame - start, fps, config: { damping: 13 } });
  return (
    <div
      className="absolute rounded-2xl border-4 border-amber-400 bg-white px-8 py-5 shadow-xl"
      style={{
        top: side === "left" ? 150 : 370,
        [side]: 60,
        opacity: frame < start ? 0 : 1,
        transform: `scale(${0.85 + 0.15 * pop})`,
      }}
    >
      <div className="font-bold text-slate-500" style={{ fontSize: 22 }}>
        {who}
      </div>
      <div className="font-bold text-slate-900" style={{ fontSize: 36 }}>
        {text}
      </div>
    </div>
  );
};

export const S1Problem: React.FC = () => {
  const frame = useCurrentFrame();
  const scroll = interpolate(frame, [60, 190], [0, 470], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const markOn = frame > 12 && frame < 90;
  const lastIndex = FLOW_MESSAGES.length - 1;
  const tagOpacity = interpolate(frame, [12, 20, 75, 90], [0, 1, 1, 0], clamp);
  const veil = interpolate(frame, [205, 215], [0, 0.55], clamp);
  return (
    <Stage caption={["「A 社への値引きは 5% まで」って、誰がいつ決めたっけ？", "チャットに流れて、言った・言わないに。"]}>
      <div
        className="relative overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
        style={{ width: 1200, height: 800 }}
      >
        <div
          className="flex items-center gap-4 border-b border-slate-200 px-8 font-bold text-slate-900"
          style={{ height: 70, fontSize: 28 }}
        >
          # 営業 1 課
          <span className="font-normal text-slate-500" style={{ fontSize: 20 }}>
            ふだんのチャット
          </span>
        </div>
        <div className="overflow-hidden" style={{ height: 730 }}>
          <div className="px-6 pt-4" style={{ transform: `translateY(${-scroll}px)` }}>
            {FLOW_MESSAGES.map((m, i) => (
              <div key={i} className="relative">
                <ChatRow msg={m} highlight={(m.mark && markOn) || (i >= lastIndex - 1 && frame > 190)} />
                {m.mark && (
                  <span
                    className="absolute top-3 right-4 rounded-full bg-amber-500 px-4 py-1 font-bold text-white"
                    style={{ fontSize: 20, opacity: tagOpacity }}
                  >
                    決まったこと
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
        <div className="absolute inset-x-0 top-0 bg-slate-50" style={{ height: 640, opacity: veil }} />
        <Quarrel start={215} who="佐藤（課長）" text="5% までって言ったよね？" side="left" />
        <Quarrel start={240} who="田中" text="聞いてないです…" side="right" />
      </div>
    </Stage>
  );
};
