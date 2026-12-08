// 場面 4（10 秒）：管理する人が下書きを確かめて「反映する」を 1 回押す → 確認の窓で OK（録画の枠。今は仮の画面）
import { interpolate, useCurrentFrame } from "remotion";
import { APP_URL_BASE, AppHeader } from "../components/AppFrame";
import { Cursor } from "../components/Cursor";
import { RecordingSlot } from "../components/RecordingSlot";
import { Stage } from "../components/Stage";
import { BRANCH, DRAFT_ITEMS, KIND_STYLE, PROJECT } from "../data";
import { RECORDINGS } from "../recordings";

const CLICK_MERGE = 110;
const CLICK_OK = 190;

export const MergeMock: React.FC = () => {
  const frame = useCurrentFrame();
  const dialog = frame >= CLICK_MERGE + 4 && frame < CLICK_OK + 4;
  const merged = frame >= CLICK_OK + 4;
  const toast = interpolate(frame, [CLICK_OK + 6, CLICK_OK + 14], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  return (
    <div className="relative h-full bg-slate-50">
      <AppHeader crumbs={["branchat", PROJECT, BRANCH, "反映のお願い"]} />
      <div
        className="absolute rounded-lg border border-slate-200 bg-white p-8"
        style={{ left: 270, top: 112, width: 1100, height: 520 }}
      >
        <div className="flex items-center gap-4">
          <span className="font-bold text-slate-900" style={{ fontSize: 30 }}>
            反映のお願い
          </span>
          <span
            className={`rounded-full px-4 py-1 font-bold ${merged ? "bg-indigo-50 text-indigo-700" : "bg-slate-100 text-slate-700"}`}
            style={{ fontSize: 18 }}
          >
            {merged ? "反映ずみ" : "下書き"}
          </span>
        </div>
        <div className="mt-6 flex flex-col gap-3">
          {DRAFT_ITEMS.map((item) => (
            <div key={item.text} className="flex items-center gap-3 rounded-md border border-slate-200 px-4 py-4">
              <span className={`shrink-0 whitespace-nowrap rounded border px-2 py-0.5 font-bold ${KIND_STYLE[item.kind]}`} style={{ fontSize: 18 }}>
                {item.kind}
              </span>
              <span className="text-slate-900" style={{ fontSize: 23 }}>
                {item.text}
              </span>
            </div>
          ))}
        </div>
        <div className="absolute flex gap-4" style={{ right: 30, bottom: 28 }}>
          <span
            className="flex items-center rounded-md border border-slate-300 px-6 text-slate-700"
            style={{ fontSize: 22, height: 60 }}
          >
            見送る
          </span>
          <span
            className={`flex items-center justify-center rounded-md font-bold text-white ${merged ? "bg-slate-300" : "bg-indigo-600"}`}
            style={{ fontSize: 22, width: 180, height: 60 }}
          >
            反映する
          </span>
        </div>
      </div>
      {dialog && (
        <div className="absolute inset-0 bg-slate-900/20">
          <div
            className="absolute rounded-lg border border-slate-200 bg-white p-8 shadow-2xl"
            style={{ left: 440, top: 238, width: 760, height: 280 }}
          >
            <div className="text-slate-900" style={{ fontSize: 25, lineHeight: 1.6 }}>
              決まったことに反映します。よろしいですか？
              <br />
              <span className="text-slate-500">（元には戻せません）</span>
            </div>
            <div className="absolute flex gap-4" style={{ right: 30, bottom: 30 }}>
              <span
                className="flex items-center rounded-md border border-slate-300 px-5 text-slate-700"
                style={{ fontSize: 21, height: 56 }}
              >
                キャンセル
              </span>
              <span
                className="flex items-center justify-center rounded-md bg-indigo-600 font-bold text-white"
                style={{ fontSize: 21, width: 140, height: 56 }}
              >
                OK
              </span>
            </div>
          </div>
        </div>
      )}
      <div
        className="absolute rounded-md border border-indigo-200 bg-indigo-50 px-6 py-3 font-bold text-indigo-700"
        style={{ left: 270, top: 660, fontSize: 22, opacity: toast }}
      >
        決まったことに反映しました。
      </div>
    </div>
  );
};

export const S4Confirm: React.FC = () => (
  <Stage caption={["人が中身を確かめてから、", "「反映する」を押す。"]}>
    <RecordingSlot source={RECORDINGS.confirm} url={`${APP_URL_BASE}/projects/…/branches/…/merge`}>
      <MergeMock />
      <Cursor
        points={[
          { frame: 0, x: 600, y: 300 },
          { frame: 40, x: 700, y: 330 },
          { frame: 100, x: 1235, y: 565 },
          { frame: 150, x: 1235, y: 565 },
          { frame: 182, x: 1085, y: 452 },
          { frame: 299, x: 1085, y: 452 },
        ]}
        clickAt={[CLICK_MERGE, CLICK_OK]}
      />
    </RecordingSlot>
  </Stage>
);
