// 本編の音：ナレーション（Gemini の声）と BGM。ファイルが無いときは何も鳴らさない（字幕だけで伝わる作り）
// ・声：narration/make-voice.mjs が public/voice/ に場面ごとの WAV を、src/voice/segments.json に置くフレームを書く
// ・BGM：public/bgm/frame-dragging.mp3。声のある間は下げ、最後の 3 秒でフェードアウト
import { AbsoluteFill, Html5Audio, Sequence, getStaticFiles, interpolate, staticFile, useCurrentFrame } from "remotion";
import segmentsJson from "../voice/segments.json";
import { FONT, GRAY, INDIGO } from "../samples/common";

type Segment = { scene: string; file: string; startFrame: number; durationFrames: number };
const SEGMENTS = (segmentsJson as { segments: Segment[] }).segments;

/**
 * 声ごとの音量の倍率（無ければ 1）。11/29 夜：変わった記録の声（--only で別に作った 1 本）が
 * ほかより約 3 dB 小さかったので 1.4 倍（+2.9 dB）。最大は -6.8 dB → 約 -3.9 dB で -1 dBFS を超えない
 */
const VOICE_GAIN: Record<string, number> = { "voice/v4-history.wav": 1.4 };

export const BGM_PATH = "bgm/frame-dragging.mp3";

/**
 * BGM の音量（Remotion の volume は 0〜1 の倍率。dB = 20·log10(倍率)）
 * ・声の無い所 0.2（-14.0 dB）：字幕だけの場面で BGM が主役になりすぎない大きさ（11/29 朝、持ち主が聞いて 0.35 は少し大きいとのことで下げた）
 * ・声のある所 0.028（-31.1 dB）：0.2 から 17.1 dB 下げる（前の 16.9 dB 以上を保つ）。言葉の聞き取りに要る「声の下 15〜20 dB」の範囲
 *   （ナレーションは 1.0 のまま。TTS の声は大きめに出るので、実際の差は check-audio で測って確かめる）
 * ・切り替わり 0.4 秒（12 フレーム）。声が始まる 0.4 秒前から下げ始め、声が終わってから 0.4 秒で戻す
 * ・頭は 0.5 秒でフェードイン、最後の 3 秒（90 フレーム）でフェードアウト
 */
export const BGM_LEVEL = { open: 0.2, underVoice: 0.028 } as const;
const DUCK_FRAMES = 12;
const FADE_IN_FRAMES = 15;
const FADE_OUT_FRAMES = 90;

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** public/ にあるファイルか（Studio と書き出しのどちらでも、public/ の一覧から調べる） */
const hasStatic = (name: string) => getStaticFiles().some((f) => f.name === name);

/** 声が鳴っている度合い（0〜1）。声の前後 DUCK_FRAMES でなめらかにつなぐ */
export const duckAmount = (frame: number, segments: Segment[]) => {
  let d = 0;
  for (const s of segments) {
    const a = s.startFrame;
    const b = s.startFrame + s.durationFrames;
    const v = interpolate(frame, [a - DUCK_FRAMES, a, b, b + DUCK_FRAMES], [0, 1, 1, 0], clamp);
    if (v > d) d = v;
  }
  return d;
};

export const bgmVolume = (frame: number, total: number, segments: Segment[]) => {
  const duck = duckAmount(frame, segments);
  const level = BGM_LEVEL.open + (BGM_LEVEL.underVoice - BGM_LEVEL.open) * duck;
  const fade = interpolate(frame, [0, FADE_IN_FRAMES, total - FADE_OUT_FRAMES, total], [0, 1, 1, 0], clamp);
  return level * fade;
};

/** 置かれている（public/ にファイルがある）声だけ */
const useVoiceSegments = () => SEGMENTS.filter((s) => hasStatic(s.file));

export const Soundtrack: React.FC<{ total: number }> = ({ total }) => {
  const voices = useVoiceSegments();
  const withBgm = hasStatic(BGM_PATH);
  return (
    <>
      {/* 曲が動画より短いときは繰り返す。extend：繰り返しても音量の f は動画の頭から数え続ける（既定の repeat だと曲の頭で 0 に戻り、下げる所がずれる） */}
      {withBgm && (
        <Html5Audio src={staticFile(BGM_PATH)} loop loopVolumeCurveBehavior="extend" volume={(f) => bgmVolume(f, total, voices)} />
      )}
      {voices.map((s) => (
        <Sequence key={s.file} from={s.startFrame} durationInFrames={s.durationFrames + 6} layout="none">
          <Html5Audio src={staticFile(s.file)} volume={VOICE_GAIN[s.file] ?? 1} />
        </Sequence>
      ))}
    </>
  );
};

/** 「声：Gemini」の小さな表記。仕組みの図の場面の右下に、声があるときだけ出す */
export const VoiceCredit: React.FC<{ frames: number }> = ({ frames }) => {
  const frame = useCurrentFrame();
  const voices = useVoiceSegments();
  if (voices.length === 0) return null;
  const o = interpolate(frame, [20, 40, frames - 12, frames], [0, 1, 1, 0], clamp);
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <div style={{ position: "absolute", right: 56, bottom: 40, fontFamily: FONT, fontSize: 26, color: GRAY, opacity: o }}>
        声：<span style={{ color: INDIGO, fontWeight: 600 }}>Gemini</span>（音声合成）
      </div>
    </AbsoluteFill>
  );
};
