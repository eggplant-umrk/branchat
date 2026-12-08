// 本編（89 秒）：案 3（大きな文字が語る）を軸に、録画の場面だけ案 1 の枠。
// 音（ナレーションと BGM）は audio.tsx。ファイルが無ければ音なしのまま書き出せる
import { AbsoluteFill, Sequence, Series } from "remotion";
import { useFonts } from "../samples/common";
import { P1Problem, P2Talk, P3Draft, P3bSwitch, P4Confirm, P5History, P5bFlow, P6Words, P7Stack, P8Community, P9Ending, V2_DURATION } from "./scenes";
import { Soundtrack, VoiceCredit } from "./audio";

export const MAIN_SCENES = [
  { id: "Main1Problem", Comp: P1Problem, frames: V2_DURATION.problem },
  { id: "Main2Talk", Comp: P2Talk, frames: V2_DURATION.talk },
  { id: "Main3Draft", Comp: P3Draft, frames: V2_DURATION.draft },
  { id: "Main3bSwitch", Comp: P3bSwitch, frames: V2_DURATION.switch },
  { id: "Main4Confirm", Comp: P4Confirm, frames: V2_DURATION.confirm },
  { id: "Main5History", Comp: P5History, frames: V2_DURATION.history },
  { id: "Main5bFlow", Comp: P5bFlow, frames: V2_DURATION.flow },
  { id: "Main6Words", Comp: P6Words, frames: V2_DURATION.words },
  { id: "Main7Stack", Comp: P7Stack, frames: V2_DURATION.stack },
  { id: "Main8Community", Comp: P8Community, frames: V2_DURATION.community },
  { id: "Main9Ending", Comp: P9Ending, frames: V2_DURATION.ending },
] as const;

export const MAIN_TOTAL = MAIN_SCENES.reduce((a, s) => a + s.frames, 0);

/** 仕組みの図の場面の始まり（「声：Gemini」を出す所） */
const STACK_FROM = MAIN_SCENES.slice(0, MAIN_SCENES.findIndex((s) => s.id === "Main7Stack")).reduce((a, s) => a + s.frames, 0);

export const Main: React.FC = () => {
  useFonts();
  return (
    <AbsoluteFill style={{ background: "#fff" }}>
      <Series>
        {MAIN_SCENES.map(({ id, Comp, frames }) => (
          <Series.Sequence key={id} durationInFrames={frames}>
            <Comp />
          </Series.Sequence>
        ))}
      </Series>
      <Sequence from={STACK_FROM} durationInFrames={V2_DURATION.stack}>
        <VoiceCredit frames={V2_DURATION.stack} />
      </Sequence>
      <Soundtrack total={MAIN_TOTAL} />
    </AbsoluteFill>
  );
};

/** 場面ごとの確かめ用（書体を待ってから描く） */
export const withFonts = (Comp: React.FC) => {
  const Wrapped: React.FC = () => {
    useFonts();
    return <Comp />;
  };
  return Wrapped;
};
