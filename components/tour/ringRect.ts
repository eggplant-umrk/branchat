// 案内の光る枠の位置。画面の端にかかる部品（スマホの画面の幅いっぱいの入力欄など）は、
// 縁取りが画面の外に出て見えない（上の線だけ見える）ので、枠を画面の内側に収め、縁取りを内側に描く（第9周）。

export type RingRect = { top: number; left: number; width: number; height: number; clipped: boolean };

/** 縁取りは枠の外側へ広がるので、枠の外側に最低これだけの余白が要る（px） */
const RING_OUTSIDE = 8;

/** 枠を画面（幅 vw・高さ vh）の内側に収める。縁取りの余白が足りない側が 1 つでもあれば、枠を画面の端までに切って clipped にする */
export function clipRing(
  spot: { top: number; left: number; width: number; height: number },
  vp: { width: number; height: number },
): RingRect {
  const right = spot.left + spot.width;
  const bottom = spot.top + spot.height;
  const clipped =
    spot.left < RING_OUTSIDE || right > vp.width - RING_OUTSIDE || spot.top < 0 || bottom > vp.height - RING_OUTSIDE;
  if (!clipped) return { top: spot.top, left: spot.left, width: spot.width, height: spot.height, clipped: false };
  const l = Math.max(spot.left, 0);
  const t = Math.max(spot.top, 0);
  const r = Math.min(right, vp.width);
  const b = Math.min(bottom, vp.height);
  return { top: t, left: l, width: Math.max(0, r - l), height: Math.max(0, b - t), clipped: true };
}

/** 画面の端で切れた枠の縁取り（内側）。strong は「まず明るくなっている所を」と促したとき */
export function insetRing(strong: boolean): string {
  return strong
    ? "inset 0 0 0 5px rgb(79, 70, 229), inset 0 0 0 13px rgba(129, 140, 248, 0.25)"
    : "inset 0 0 0 3px rgb(99, 102, 241), inset 0 0 0 8px rgba(129, 140, 248, 0.2)";
}
