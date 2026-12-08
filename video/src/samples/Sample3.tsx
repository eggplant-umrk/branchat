// 案 3（10 秒）：文字が主役（キネティック・タイポグラフィ）。言葉が順に出て、語る。
// 前半：「値引きは / 5% / まで。」→「誰が？ いつ？ 決めたっけ？」。後半：「Gemini が 読んで」→ 決まったことが 1 行ずつ並ぶ → 小さな画面
// 字幕は出さない（大きな文字が字幕の代わり）
import { AbsoluteFill, Audio, Sequence, staticFile, useCurrentFrame } from "remotion";
import { BGM_FILE, DRAFT, FONT, GRAY, INDIGO, INK, LogoMark, inOut, ramp, useSpring, useFonts } from "./common";

/** 1 語：下から spring で上がって出る */
const Word: React.FC<{ at: number; children: React.ReactNode; size: number; color?: string; weight?: number }> = ({
  at,
  children,
  size,
  color = INK,
  weight = 700,
}) => {
  const s = useSpring(at, 18);
  const frame = useCurrentFrame();
  return (
    <span
      style={{
        display: "inline-block",
        fontFamily: FONT,
        fontSize: size,
        fontWeight: weight,
        color,
        letterSpacing: "-0.01em",
        opacity: frame < at ? 0 : Math.min(1, s * 1.4),
        transform: `translateY(${(1 - s) * 40}px)`,
        lineHeight: 1.05,
      }}
    >
      {children}
    </span>
  );
};

const Problem: React.FC = () => {
  const frame = useCurrentFrame();
  const first = inOut(frame, 0, 1, 62, 74);
  const second = inOut(frame, 70, 71, 140, 152);
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
      <div style={{ position: "absolute", opacity: first, display: "flex", alignItems: "baseline", gap: 28 }}>
        <Word at={4} size={96}>
          値引きは
        </Word>
        <Word at={14} size={280} color={INDIGO} weight={800}>
          5%
        </Word>
        <Word at={26} size={96}>
          まで。
        </Word>
      </div>
      <div style={{ position: "absolute", opacity: frame >= 40 ? first : 0, top: 700, fontFamily: FONT, fontSize: 34, color: GRAY }}>
        ……と、先月のチャットのどこかで。
      </div>
      <div style={{ position: "absolute", opacity: second, display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
        <div style={{ display: "flex", gap: 40 }}>
          <Word at={76} size={120}>
            誰が？
          </Word>
          <Word at={88} size={120}>
            いつ？
          </Word>
        </div>
        <Word at={102} size={150} color={INDIGO} weight={800}>
          決めたっけ？
        </Word>
      </div>
    </AbsoluteFill>
  );
};

const Draft: React.FC = () => {
  const t = useCurrentFrame();
  const lift = ramp(t, 40, 62);
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
      <div
        style={{
          position: "absolute",
          top: 430 - lift * 270,
          display: "flex",
          gap: 26,
          alignItems: "baseline",
          transform: `scale(${1 - lift * 0.45})`,
        }}
      >
        <Word at={2} size={140} color={INDIGO} weight={800}>
          Gemini
        </Word>
        <Word at={12} size={100}>
          が
        </Word>
        <Word at={20} size={100}>
          読んで、
        </Word>
      </div>
      <div style={{ position: "absolute", top: 330, display: "flex", flexDirection: "column", gap: 26, width: 1180 }}>
        {DRAFT.map((d, i) => {
          const o = ramp(t, 62 + i * 12, 80 + i * 12);
          return (
            <div
              key={d.text}
              style={{
                opacity: o,
                transform: `translateX(${(1 - o) * 40}px)`,
                display: "flex",
                alignItems: "baseline",
                gap: 32,
                fontFamily: FONT,
                borderLeft: `6px solid ${i === 0 ? INDIGO : "#cbd5e1"}`,
                paddingLeft: 30,
              }}
            >
              <span style={{ fontSize: 34, fontWeight: 600, color: i === 0 ? INDIGO : GRAY, width: 110 }}>{d.kind}</span>
              <span style={{ fontSize: 58, fontWeight: 700, color: INK }}>{d.text}</span>
            </div>
          );
        })}
      </div>
      <div
        style={{
          position: "absolute",
          bottom: 90,
          display: "flex",
          alignItems: "center",
          gap: 16,
          fontFamily: FONT,
          fontSize: 34,
          color: GRAY,
          opacity: ramp(t, 110, 128),
        }}
      >
        <LogoMark size={44} />
        <span>
          決まったことの<span style={{ color: INK, fontWeight: 600 }}>下書き</span>。確かめて押すのは人。
        </span>
      </div>
    </AbsoluteFill>
  );
};

export const Sample3: React.FC = () => {
  useFonts();
  return (
    <AbsoluteFill style={{ background: "#ffffff" }}>
      {BGM_FILE && <Audio src={staticFile(BGM_FILE)} volume={0.4} />}
      <Sequence durationInFrames={155}>
        <Problem />
      </Sequence>
      <Sequence from={155}>
        <Draft />
      </Sequence>
    </AbsoluteFill>
  );
};
