// 場面 7b（5 秒、終わりの前）：PTA・自治会・サークルの役員会でも。
// 毎年人が入れ替わり「去年何を決めた？」が消える → 決まったことと根拠が引き継がれる
import { interpolate, useCurrentFrame } from "remotion";
import { Stage } from "../components/Stage";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

export const S7bCommunity: React.FC = () => {
  const frame = useCurrentFrame();
  const left = interpolate(frame, [8, 18], [0, 1], clamp);
  const arrow = interpolate(frame, [40, 50], [0, 1], clamp);
  const right = interpolate(frame, [50, 62], [0, 1], clamp);
  return (
    <Stage caption={["PTA・自治会・サークルの役員会でも。", "人が替わっても、決まったことと根拠が引き継がれる。"]}>
      <div className="flex flex-col items-center" style={{ paddingTop: 110 }}>
        <div className="font-bold text-slate-900" style={{ fontSize: 56 }}>
          PTA・自治会・サークルの役員会でも
        </div>
        <div className="mt-16 flex items-center gap-10">
          <div
            className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white px-10 py-8"
            style={{ width: 640, height: 380, opacity: left }}
          >
            <div className="text-slate-500" style={{ fontSize: 26 }}>
              毎年、役員が入れ替わる
            </div>
            <div className="font-bold text-slate-900" style={{ fontSize: 40 }}>
              「去年、何を決めたっけ？」
            </div>
            <div className="text-slate-500" style={{ fontSize: 24, lineHeight: 1.6 }}>
              引き継ぎのメモは見つからない。
              <br />
              同じ話し合いを、また一から。
            </div>
          </div>
          <div className="text-slate-400" style={{ fontSize: 64, opacity: arrow }}>
            →
          </div>
          <div
            className="flex flex-col gap-4 rounded-2xl border-4 border-indigo-600 bg-white px-10 py-8"
            style={{ width: 640, height: 380, opacity: right }}
          >
            <div className="font-bold text-indigo-600" style={{ fontSize: 26 }}>
              branchat の「決まったこと」
            </div>
            <div className="flex items-center gap-3">
              <span
                className="rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-bold text-indigo-700"
                style={{ fontSize: 22 }}
              >
                決定
              </span>
              <span className="font-bold text-slate-900" style={{ fontSize: 30 }}>
                夏祭りの会費は 1 家庭 500 円
              </span>
            </div>
            <div className="text-slate-500" style={{ fontSize: 22 }}>
              根拠：去年 6 月の役員会の話し合い
            </div>
            <div className="mt-2 font-bold text-slate-900" style={{ fontSize: 28 }}>
              新しい役員も、すぐ分かる
            </div>
          </div>
        </div>
      </div>
    </Stage>
  );
};
