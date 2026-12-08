// 本編（案 3 を軸に、録画の場面だけ案 1 の枠）の部品。
import type { ReactNode } from "react";
import { Freeze, interpolate, OffthreadVideo, Sequence, staticFile, useCurrentFrame, Easing } from "remotion";
import { FONT, INDIGO, INK, SoftCursor, useSpring } from "../samples/common";
import { REC_SIZE, type Box, type RecordingSource } from "../recordings";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const ease = Easing.bezier(0.45, 0, 0.2, 1);

/** 1 語：下から spring で上がって出る（案 3 と同じ動き） */
export const Word: React.FC<{ at: number; children: ReactNode; size: number; color?: string; weight?: number }> = ({
  at,
  children,
  size,
  color = INK,
  weight = 700,
}) => {
  const s = useSpring(at, 18);
  const frame = useCurrentFrame();
  return (
    <span
      style={{
        display: "inline-block",
        fontFamily: FONT,
        fontSize: size,
        fontWeight: weight,
        color,
        letterSpacing: "-0.01em",
        opacity: frame < at ? 0 : Math.min(1, s * 1.4),
        transform: `translateY(${(1 - s) * 40}px)`,
        lineHeight: 1.1,
      }}
    >
      {children}
    </span>
  );
};

/** 中央に置く文字のまとまり。show の範囲だけ見せる（出入りはなめらかに） */
export const Block: React.FC<{ from: number; to: number; top?: number; children: ReactNode; gap?: number; column?: boolean }> = ({
  from,
  to,
  top,
  children,
  gap = 24,
  column,
}) => {
  const frame = useCurrentFrame();
  const o = interpolate(frame, [from, from + 1, to - 12, to], [0, 1, 1, 0], clamp);
  const y = interpolate(frame, [to - 12, to], [0, -20], clamp);
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        top: top ?? "50%",
        transform: `translateY(${top === undefined ? "-50%" : "0"}) translateY(${y}px)`,
        display: "flex",
        flexDirection: column ? "column" : "row",
        alignItems: column ? "center" : "baseline",
        justifyContent: "center",
        gap,
        opacity: o,
      }}
    >
      {children}
    </div>
  );
};

type CamKey = { at: number; box: Box | null };

const FULL: Box = { x: 0, y: 0, w: REC_SIZE.width, h: REC_SIZE.height };

/** カメラ：キーの間をゆっくり動く。寄る先の箱が画面の中央に来て、箱が切れない大きさで寄る */
const camera = (t: number, keys: CamKey[]) => {
  const boxes = keys.map((k) => k.box ?? FULL);
  // 同じフレームが並ぶと interpolate が落ちるので、必ず 1 フレーム以上ずつ増えるようにする
  const at: number[] = [];
  keys.forEach((k, i) => at.push(i === 0 ? k.at : Math.max(k.at, at[i - 1] + 1)));
  const pick = (f: (b: Box) => number) =>
    keys.length === 1 ? f(boxes[0]) : interpolate(t, at, boxes.map(f), { ...clamp, easing: ease });
  const box = { x: pick((b) => b.x), y: pick((b) => b.y), w: pick((b) => b.w), h: pick((b) => b.h) };
  const W = REC_SIZE.width;
  const H = REC_SIZE.height;
  const z = Math.max(1, Math.min(1.7, W / box.w, H / box.h));
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const tx = Math.min(0, Math.max(W - W * z, W / 2 - cx * z));
  const ty = Math.min(0, Math.max(H - H * z, H / 2 - cy * z));
  return { z, tx, ty };
};

/** 箱を広げる（寄りすぎて周りが切れないように、見せたい所の周りに余白を足す） */
export const pad = (b: Box, m: number): Box => ({ x: b.x - m, y: b.y - m, w: b.w + m * 2, h: b.h + m * 2 });

export const DISPLAY_W = 1400;
const DISPLAY_SCALE = DISPLAY_W / REC_SIZE.width;
export const DISPLAY_H = Math.round(REC_SIZE.height * DISPLAY_SCALE);

/**
 * 録画の枠（案 1）：角丸・柔らかい影・ゆっくり寄る。
 * 録画があれば録画を、無ければ仮の画面（mock）を出す。
 * mockKeys は仮の画面のカメラ、録画のときは source.focus へ focusFrom〜focusTo で寄る。
 */
export const RecFrame: React.FC<{
  source: RecordingSource;
  mock: ReactNode;
  mockKeys: CamKey[];
  focusFrom: number;
  focusTo: number;
  durationFrames: number;
}> = ({ source, mock, mockKeys, focusFrom, focusTo }) => {
  const t = useCurrentFrame();
  const keys: CamKey[] = source
    ? source.focus
      ? [
          { at: 0, box: null },
          { at: source.focusFrom ?? focusFrom, box: null },
          { at: source.focusTo ?? focusTo, box: pad(source.focus, 60) },
        ]
      : [{ at: 0, box: null }]
    : mockKeys;
  const cam = camera(t, keys);
  const enter = useSpring(0, 200);
  // 寄ったときに切れる側の端は、うすく消えるようにする（くっきり切れて見えないように）
  const W = REC_SIZE.width;
  const soft = Math.min(16, (cam.z - 1) * 40);
  const left = cam.tx < -1 ? soft : 0;
  const right = cam.tx > W - W * cam.z + 1 ? soft : 0;
  const mask =
    left + right > 0.2
      ? `linear-gradient(90deg, transparent 0, #000 ${left}%, #000 ${100 - right}%, transparent 100%)`
      : undefined;
  return (
    <div
      style={{
        width: DISPLAY_W,
        height: DISPLAY_H,
        borderRadius: 24,
        overflow: "hidden",
        background: "#fff",
        boxShadow: "0 30px 80px rgba(15,23,42,0.14), 0 0 0 1px rgba(15,23,42,0.05)",
        opacity: enter,
        transform: `scale(${0.96 + 0.04 * enter})`,
      }}
    >
      <div style={{ width: REC_SIZE.width, height: REC_SIZE.height, transform: `scale(${DISPLAY_SCALE})`, transformOrigin: "top left" }}>
        <div style={{ width: REC_SIZE.width, height: REC_SIZE.height, overflow: "hidden", WebkitMaskImage: mask, maskImage: mask }}>
          <div
            style={{
              width: REC_SIZE.width,
              height: REC_SIZE.height,
              transform: `translate(${cam.tx}px, ${cam.ty}px) scale(${cam.z})`,
              transformOrigin: "top left",
              position: "relative",
              fontFamily: FONT,
            }}
          >
            {source ? (
              <RecVideo source={source} />
            ) : (
              mock
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

/** 録画を流す。endAtSec があれば、そこから先は最後の画面で止める */
const RecVideo: React.FC<{ source: NonNullable<RecordingSource> }> = ({ source }) => {
  const rate = source.playbackRate ?? 1;
  const start = source.startFromSec ?? 0;
  const video = (
    <OffthreadVideo
      src={staticFile(source.file)}
      startFrom={Math.round(start * 30)}
      playbackRate={rate}
      muted
      style={{ width: REC_SIZE.width, height: REC_SIZE.height }}
    />
  );
  if (source.endAtSec === undefined) return video;
  const seg = Math.max(1, Math.round(((source.endAtSec - start) * 30) / rate));
  return (
    <>
      <Sequence durationInFrames={seg} layout="none">
        {video}
      </Sequence>
      <Sequence from={seg} layout="none">
        <Freeze frame={seg - 1}>{video}</Freeze>
      </Sequence>
    </>
  );
};

/** 仮の画面の上のマウス（点の列をなめらかにたどる） */
export const MockCursor: React.FC<{ points: { at: number; x: number; y: number }[]; clicks: number[] }> = ({ points, clicks }) => {
  const t = useCurrentFrame();
  const at = points.map((p) => p.at);
  const x = interpolate(t, at, points.map((p) => p.x), { ...clamp, easing: ease });
  const y = interpolate(t, at, points.map((p) => p.y), { ...clamp, easing: ease });
  return <SoftCursor x={x} y={y} pressed={clicks.some((c) => t >= c && t < c + 6)} />;
};

/** ロゴ B（印＋文字）。docs/product/logo/b-full.svg と同じ形（文字の ch だけ indigo） */
export const LogoFull: React.FC<{ height: number }> = ({ height }) => (
  <svg height={height} viewBox="0 0 236 64">
    <path d="M16 6h32a10 10 0 0 1 10 10v22a10 10 0 0 1-10 10H26l-12 10v-10.6A10 10 0 0 1 6 38V16A10 10 0 0 1 16 6z" fill={INDIGO} />
    <path d="M15 34H49" stroke="#fff" strokeWidth={5.5} strokeLinecap="round" fill="none" />
    <path d="M22 34C28 34 30 19 44 18" stroke="#fff" strokeWidth={5.5} strokeLinecap="round" fill="none" />
    <text x={78} y={44} fontFamily={FONT} fontSize={34} fontWeight={700} letterSpacing={-0.5}>
      <tspan fill={INK}>bran</tspan>
      <tspan fill={INDIGO}>ch</tspan>
      <tspan fill={INK}>at</tspan>
    </text>
  </svg>
);
