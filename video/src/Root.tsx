// コンポジションの一覧：
//   Demo        … 本編（案 3 を軸に、録画の場面だけ案 1 の枠）。npm run render で書き出す
//   Main1〜9    … 本編の場面ごとの確かめ用
//   DemoV1      … 最初の下ごしらえの版（参考に残す）と、その場面（Scene1〜8）
//   Sample1〜3  … 見た目の見本 3 案
import "./index.css";
import { Composition } from "remotion";
import { Demo, SCENES } from "./Demo";
import { Sample1 } from "./samples/Sample1";
import { Sample2 } from "./samples/Sample2";
import { Sample3 } from "./samples/Sample3";
import { MAIN_SCENES, MAIN_TOTAL, Main, withFonts } from "./v2/Main";
import { FPS, HEIGHT, TOTAL_FRAMES, WIDTH } from "./theme";

const MAIN_SCENE_COMPS = MAIN_SCENES.map((s) => ({ ...s, Wrapped: withFonts(s.Comp) }));

export const Root: React.FC = () => (
  <>
    <Composition id="Demo" component={Main} durationInFrames={MAIN_TOTAL} fps={FPS} width={WIDTH} height={HEIGHT} />
    {MAIN_SCENE_COMPS.map(({ id, Wrapped, frames }) => (
      <Composition key={id} id={id} component={Wrapped} durationInFrames={frames} fps={FPS} width={WIDTH} height={HEIGHT} />
    ))}
    <Composition id="DemoV1" component={Demo} durationInFrames={TOTAL_FRAMES} fps={FPS} width={WIDTH} height={HEIGHT} />
    {SCENES.map(({ id, Comp, frames }) => (
      <Composition key={id} id={id} component={Comp} durationInFrames={frames} fps={FPS} width={WIDTH} height={HEIGHT} />
    ))}
    {/* 見た目の見本 3 案（各 10 秒） */}
    <Composition id="Sample1" component={Sample1} durationInFrames={300} fps={FPS} width={WIDTH} height={HEIGHT} />
    <Composition id="Sample2" component={Sample2} durationInFrames={300} fps={FPS} width={WIDTH} height={HEIGHT} />
    <Composition id="Sample3" component={Sample3} durationInFrames={300} fps={FPS} width={WIDTH} height={HEIGHT} />
  </>
);
