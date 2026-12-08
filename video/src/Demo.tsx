// 本編（85 秒）：9 つの場面を順に並べる
import { AbsoluteFill, Series } from "remotion";
import { S1Problem } from "./scenes/S1Problem";
import { S2Talk } from "./scenes/S2Talk";
import { S3Draft } from "./scenes/S3Draft";
import { S4Confirm } from "./scenes/S4Confirm";
import { S5List } from "./scenes/S5List";
import { S6Words } from "./scenes/S6Words";
import { S7Stack } from "./scenes/S7Stack";
import { S7bCommunity } from "./scenes/S7bCommunity";
import { S8Ending } from "./scenes/S8Ending";
import { DURATION } from "./theme";

export const SCENES = [
  { id: "Scene1Problem", Comp: S1Problem, frames: DURATION.problem },
  { id: "Scene2Talk", Comp: S2Talk, frames: DURATION.talk },
  { id: "Scene3Draft", Comp: S3Draft, frames: DURATION.draft },
  { id: "Scene4Confirm", Comp: S4Confirm, frames: DURATION.confirm },
  { id: "Scene5List", Comp: S5List, frames: DURATION.list },
  { id: "Scene6Words", Comp: S6Words, frames: DURATION.words },
  { id: "Scene7Stack", Comp: S7Stack, frames: DURATION.stack },
  { id: "Scene7bCommunity", Comp: S7bCommunity, frames: DURATION.community },
  { id: "Scene8Ending", Comp: S8Ending, frames: DURATION.ending },
] as const;

export const Demo: React.FC = () => (
  <AbsoluteFill className="bg-slate-50">
    <Series>
      {SCENES.map(({ id, Comp, frames }) => (
        <Series.Sequence key={id} durationInFrames={frames}>
          <Comp />
        </Series.Sequence>
      ))}
    </Series>
  </AbsoluteFill>
);
