// 案 1（10 秒）：白基調。製品紹介の映像のように、静かで上品に。
// 前半：決まりごとがチャットに流れて消える → 「誰が、いつ決めた？」。後半：Gemini が下書きを作る（仮の画面）
import { AbsoluteFill, Audio, Sequence, staticFile, useCurrentFrame } from "remotion";
import { BGM_FILE, DraftMock, FONT, GRAY, INDIGO, INK, LogoMark, SoftCursor, SoftFrame, Subtitle, draftCamera, inOut, ramp, useFonts } from "./common";

const BUBBLES = [
  { text: "来週の商談、値引きはどこまで？", mark: false },
  { text: "A 社への値引きは 5% までで", mark: true },
  { text: "承知しました", mark: false },
  { text: "B 社のアポ、木曜で取れました", mark: false },
  { text: "週報、今日中にお願いします", mark: false },
];

const Problem: React.FC = () => {
  const frame = useCurrentFrame();
  const drift = ramp(frame, 30, 110) * 260;
  const fadeAll = 1 - ramp(frame, 70, 100);
  const head = inOut(frame, 92, 108, 150, 162);
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 18, transform: `translateY(${80 - drift}px)`, opacity: fadeAll }}>
        {BUBBLES.map((b, i) => {
          const o = ramp(frame, i * 5, i * 5 + 14);
          return (
            <div
              key={b.text}
              style={{
                opacity: o,
                alignSelf: i % 2 ? "flex-end" : "flex-start",
                fontFamily: FONT,
                fontSize: 32,
                padding: "16px 28px",
                borderRadius: 22,
                background: b.mark ? "#fff" : "#f1f5f9",
                color: b.mark ? INK : GRAY,
                fontWeight: b.mark ? 600 : 400,
                boxShadow: b.mark ? `0 0 0 2px ${INDIGO}` : "none",
              }}
            >
              {b.text}
            </div>
          );
        })}
      </div>
      <div
        style={{
          position: "absolute",
          fontFamily: FONT,
          fontSize: 84,
          fontWeight: 600,
          letterSpacing: "0.01em",
          color: INK,
          opacity: head,
          transform: `translateY(${(1 - ramp(frame, 92, 112)) * 16}px)`,
        }}
      >
        誰が、いつ決めた？
      </div>
    </AbsoluteFill>
  );
};

const Draft: React.FC = () => {
  const t = useCurrentFrame();
  const cam = draftCamera(t);
  const o = ramp(t, 0, 18);
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", opacity: o }}>
      <div style={{ position: "absolute", top: 70, left: 0, right: 0, textAlign: "center", fontFamily: FONT, fontSize: 30, color: GRAY }}>
        AI：<span style={{ color: INDIGO, fontWeight: 600 }}>Gemini</span>
      </div>
      <div style={{ transform: `translateY(-10px) scale(${0.9 + 0.03 * ramp(t, 0, 30)})` }}>
        <SoftFrame width={1280} height={700} zoom={cam.zoom} originX={cam.originX} originY={cam.originY}>
          <DraftMock t={t} press={cam.press} ready={cam.ready} />
          <SoftCursor x={cam.mx} y={cam.my} pressed={cam.pressed} />
        </SoftFrame>
      </div>
    </AbsoluteFill>
  );
};

export const Sample1: React.FC = () => {
  useFonts();
  return (
    <AbsoluteFill style={{ background: "#ffffff" }}>
      {BGM_FILE && <Audio src={staticFile(BGM_FILE)} volume={0.4} />}
      <Sequence durationInFrames={165}>
        <Problem />
      </Sequence>
      <Sequence from={150}>
        <Draft />
      </Sequence>
      <Subtitle text="チャットに流れた決まりごとは、見えなくなる。" from={6} to={150} />
      <Subtitle text="Gemini が話し合いを読み、決まったことを下書きする。" from={160} to={300} />
      <div style={{ position: "absolute", right: 56, bottom: 56, opacity: 0.9 }}>
        <LogoMark size={36} />
      </div>
    </AbsoluteFill>
  );
};
