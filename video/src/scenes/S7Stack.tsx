// 場面 7（10 秒）：仕組みの図。
// 図は docs/architecture/StackDiagram.tsx の写し（src/external/StackDiagram.tsx）。
// video/ の外から直接 import すると、react がアプリ側の node_modules から読まれて二重になることがあるため、写して使う。
// 元の図が変わったら、写し直すだけでよい（大きさ 1000×620 のまま、ここで 1.3 倍にして出す）。
import { interpolate, useCurrentFrame } from "remotion";
import { Stage } from "../components/Stage";
import StackDiagram from "../external/StackDiagram";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const SCALE = 1.3;

export const S7Stack: React.FC = () => {
  const frame = useCurrentFrame();
  const o = interpolate(frame, [0, 12], [0, 1], clamp);
  const zoom = interpolate(frame, [0, 300], [1, 1.02], clamp);
  return (
    <Stage caption={["AI は Google の Gemini（使えないときは Claude）。", "データとログインは Supabase。"]}>
      <div style={{ width: 1000 * SCALE, height: 620 * SCALE, opacity: o }}>
        <div className="bg-white" style={{ width: 1000, transform: `scale(${SCALE * zoom})`, transformOrigin: "top left" }}>
          <StackDiagram />
        </div>
      </div>
    </Stage>
  );
};
