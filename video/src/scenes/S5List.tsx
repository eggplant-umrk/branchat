// 場面 5（9 秒）：「決まったこと」の一覧に残る（録画の枠。今は仮の画面）
import { interpolate, useCurrentFrame } from "remotion";
import { APP_URL_BASE, AppHeader } from "../components/AppFrame";
import { RecordingSlot } from "../components/RecordingSlot";
import { Stage } from "../components/Stage";
import { BRANCH, DRAFT_ITEMS, KIND_STYLE, PROJECT, type DraftItem } from "../data";
import { RECORDINGS } from "../recordings";

const OLD_ITEMS: DraftItem[] = [
  { kind: "決定", text: "提案書は 12 月 3 日に出す", from: "" },
  { kind: "決定", text: "A 社の窓口は鈴木さん", from: "" },
];

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

const Row: React.FC<{ item: DraftItem; fresh?: boolean; start?: number }> = ({ item, fresh, start = 0 }) => {
  const frame = useCurrentFrame();
  const o = fresh ? interpolate(frame, [start, start + 10], [0, 1], clamp) : 1;
  const glow = fresh ? interpolate(frame, [start + 10, start + 120], [1, 0.4], clamp) : 0;
  return (
    <div
      className="flex items-center gap-3 rounded-md border px-4 py-4"
      style={{
        opacity: o,
        borderColor: fresh ? "#c7d2fe" : "#e2e8f0",
        background: fresh ? `rgba(238,242,255,${glow})` : "#fff",
      }}
    >
      <span className={`shrink-0 whitespace-nowrap rounded border px-2 py-0.5 font-bold ${KIND_STYLE[item.kind]}`} style={{ fontSize: 18 }}>
        {item.kind}
      </span>
      <span className="flex-1 text-slate-900" style={{ fontSize: 23 }}>
        {item.text}
      </span>
      {fresh && (
        <span className="rounded bg-indigo-100 px-2 py-0.5 font-bold text-indigo-700" style={{ fontSize: 17 }}>
          いま載った
        </span>
      )}
    </div>
  );
};

const BRANCHES = [
  { name: BRANCH, state: "反映ずみ", cls: "bg-indigo-50 text-indigo-700" },
  { name: "提案書の構成", state: "話し合い中", cls: "bg-indigo-50 text-indigo-700" },
  { name: "導入の日程", state: "話し合い中", cls: "bg-indigo-50 text-indigo-700" },
];

export const ProjectMock: React.FC = () => (
  <div className="flex h-full flex-col bg-slate-50">
    <AppHeader crumbs={["branchat", PROJECT]} />
    <div className="flex flex-1 gap-6 p-6">
      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-6" style={{ flex: 1.6 }}>
        <div className="font-bold text-slate-900" style={{ fontSize: 28 }}>
          決まったこと
        </div>
        {OLD_ITEMS.map((it) => (
          <Row key={it.text} item={it} />
        ))}
        {DRAFT_ITEMS.map((it, i) => (
          <Row key={it.text} item={it} fresh start={25 + i * 15} />
        ))}
      </div>
      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-6" style={{ flex: 1 }}>
        <div className="font-bold text-slate-900" style={{ fontSize: 28 }}>
          話し合い
        </div>
        {BRANCHES.map((b) => (
          <div key={b.name} className="flex items-center justify-between rounded-md border border-slate-200 px-4 py-4">
            <span className="text-slate-900" style={{ fontSize: 22 }}>
              {b.name}
            </span>
            <span className={`rounded-full px-3 py-0.5 ${b.cls}`} style={{ fontSize: 17 }}>
              {b.state}
            </span>
          </div>
        ))}
      </div>
    </div>
  </div>
);

export const S5List: React.FC = () => (
  <Stage caption={["決まったことは、一覧に残る。", "あとから来た人も、すぐ分かる。"]}>
    <RecordingSlot source={RECORDINGS.list} url={`${APP_URL_BASE}/projects/…`}>
      <ProjectMock />
    </RecordingSlot>
  </Stage>
);
