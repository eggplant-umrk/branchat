// 案 2（10 秒）：暗い背景に indigo が浮かぶ、締まった印象。
// 前半：チャットが流れ、5% の決まりが流れ去る → 「言った。言わない。」。後半：明るい画面の枠が暗がりに浮かび、Gemini が下書きする
import { AbsoluteFill, Audio, Sequence, staticFile, useCurrentFrame } from "remotion";
import { BGM_FILE, DraftMock, FONT, INDIGO_SOFT, LogoMark, SoftCursor, SoftFrame, Subtitle, draftCamera, inOut, ramp, useFonts } from "./common";

const BG = "#0b0b12";

const FLOW = [
  "来週の商談、値引きはどこまで？",
  "A 社への値引きは 5% までで",
  "承知しました",
  "B 社のアポ、木曜で取れました",
  "見積書のひな形を差し替えました",
  "週報、今日中にお願いします",
  "展示会のブース、2 名で回せますか",
  "経費の締めは明日です",
];

const Problem: React.FC = () => {
  const frame = useCurrentFrame();
  const scroll = ramp(frame, 20, 120) * 560;
  const listO = 1 - ramp(frame, 88, 112);
  const head = inOut(frame, 100, 116, 150, 162);
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
      <div style={{ height: 620, overflow: "hidden", width: 900, opacity: listO, maskImage: "linear-gradient(transparent, #000 18%, #000 82%, transparent)" }}>
        <div style={{ transform: `translateY(${120 - scroll}px)`, display: "flex", flexDirection: "column", gap: 16 }}>
          {FLOW.map((text, i) => {
            const mark = i === 1;
            return (
              <div
                key={text}
                style={{
                  fontFamily: FONT,
                  fontSize: 30,
                  padding: "16px 26px",
                  borderRadius: 18,
                  background: "#15151f",
                  color: mark ? "#fff" : "#94a3b8",
                  fontWeight: mark ? 600 : 400,
                  border: `1.5px solid ${mark ? INDIGO_SOFT : "#23232f"}`,
                }}
              >
                {text}
              </div>
            );
          })}
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          fontFamily: FONT,
          fontSize: 96,
          fontWeight: 600,
          color: "#fff",
          opacity: head,
          letterSpacing: "0.02em",
          transform: `translateY(${(1 - ramp(frame, 100, 120)) * 16}px)`,
        }}
      >
        言った。<span style={{ color: INDIGO_SOFT }}>言わない。</span>
      </div>
    </AbsoluteFill>
  );
};

const Draft: React.FC = () => {
  const t = useCurrentFrame();
  const cam = draftCamera(t);
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", opacity: ramp(t, 0, 18) }}>
      <div style={{ position: "absolute", top: 66, left: 0, right: 0, textAlign: "center", fontFamily: FONT, fontSize: 30, color: "#94a3b8" }}>
        AI：<span style={{ color: INDIGO_SOFT, fontWeight: 600 }}>Gemini</span>
      </div>
      <div style={{ transform: `translateY(-10px) scale(${0.9 + 0.03 * ramp(t, 0, 32)})` }}>
        <SoftFrame dark width={1280} height={700} zoom={cam.zoom} originX={cam.originX} originY={cam.originY}>
          <DraftMock t={t} press={cam.press} ready={cam.ready} />
          <SoftCursor x={cam.mx} y={cam.my} pressed={cam.pressed} />
        </SoftFrame>
      </div>
    </AbsoluteFill>
  );
};

export const Sample2: React.FC = () => {
  useFonts();
  return (
    <AbsoluteFill style={{ background: BG }}>
      {/* 上から淡い indigo のにじみ（動かさない） */}
      <AbsoluteFill style={{ background: "radial-gradient(ellipse 60% 45% at 50% 0%, rgba(79,70,229,0.28), transparent 70%)" }} />
      {BGM_FILE && <Audio src={staticFile(BGM_FILE)} volume={0.4} />}
      <Sequence durationInFrames={165}>
        <Problem />
      </Sequence>
      <Sequence from={150}>
        <Draft />
      </Sequence>
      <Subtitle dark text="決まりごとは、チャットの向こうへ流れていく。" from={6} to={150} />
      <Subtitle dark text="Gemini が話し合いを読み、決まったことを下書きする。" from={160} to={300} />
      <div style={{ position: "absolute", right: 56, bottom: 56 }}>
        <LogoMark size={36} color="#6366f1" />
      </div>
    </AbsoluteFill>
  );
};
