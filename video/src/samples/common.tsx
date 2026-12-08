// 見本 3 案の共通部品。
// 書体は 2 つ：英字・数字は Inter、日本語は Noto Sans JP（どちらも OFL-1.1、npm の @fontsource-variable から読む）。
// 色はロゴ B の indigo（#4f46e5）と、白・黒・グレーだけ。動きは spring とイーズだけ（回転・爆発・光の効果は使わない）。
import "@fontsource-variable/inter";
import "@fontsource-variable/noto-sans-jp";
import { useEffect, useState, type ReactNode } from "react";
import { continueRender, delayRender, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

export const FONT = '"Inter Variable", "Noto Sans JP Variable", sans-serif';
export const INDIGO = "#4f46e5";
export const INDIGO_SOFT = "#a5b4fc"; // 暗い背景の上で使う indigo（indigo-300）
export const INK = "#0f172a";
export const GRAY = "#64748b";
export const LINE = "#e2e8f0";

/** BGM（public/ に置いたら名前を書く。null のあいだは音なし。音が無くても伝わる作りにしてある） */
export const BGM_FILE: string | null = null;

/** 書体の読み込みが終わるまで描かない（終わる前の書き出しで字体が崩れないように） */
export const useFonts = () => {
  const [handle] = useState(() => delayRender("書体の読み込み"));
  useEffect(() => {
    Promise.all([
      document.fonts.load('600 40px "Inter Variable"'),
      document.fonts.load('600 40px "Noto Sans JP Variable"', "あ決"),
    ])
      .then(() => continueRender(handle))
      .catch(() => continueRender(handle));
  }, [handle]);
};

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const easeOut = Easing.bezier(0.22, 1, 0.36, 1);

/** a〜b フレームで 0→1（なめらかに止まる） */
export const ramp = (frame: number, a: number, b: number) => interpolate(frame, [a, b], [0, 1], { ...clamp, easing: easeOut });

/** 出てきて、消える（in の始まり・終わり、out の始まり・終わり） */
export const inOut = (frame: number, a: number, b: number, c: number, d: number) =>
  interpolate(frame, [a, b, c, d], [0, 1, 1, 0], { ...clamp, easing: Easing.inOut(Easing.cubic) });

export const useSpring = (delay: number, damping = 200) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: frame - delay, fps, config: { damping, mass: 0.9 } });
};

/** ロゴ B の印（吹き出し＋枝分かれの線）。docs/product/logo/b-mark.svg と同じ形 */
export const LogoMark: React.FC<{ size: number; color?: string }> = ({ size, color = INDIGO }) => (
  <svg width={size} height={size} viewBox="0 0 64 64">
    <path d="M16 6h32a10 10 0 0 1 10 10v22a10 10 0 0 1-10 10H26l-12 10v-10.6A10 10 0 0 1 6 38V16A10 10 0 0 1 16 6z" fill={color} />
    <path d="M15 34H49" stroke="#fff" strokeWidth={5.5} strokeLinecap="round" fill="none" />
    <path d="M22 34C28 34 30 19 44 18" stroke="#fff" strokeWidth={5.5} strokeLinecap="round" fill="none" />
  </svg>
);

/** 字幕：どの場面も同じ書体・同じ位置（下から 84px、中央）。カードは付けず、文字だけ */
export const Subtitle: React.FC<{ text: string; from: number; to: number; dark?: boolean }> = ({ text, from, to, dark }) => {
  const frame = useCurrentFrame();
  const o = inOut(frame, from, from + 12, to - 10, to);
  const y = (1 - ramp(frame, from, from + 16)) * 10;
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 84,
        textAlign: "center",
        fontFamily: FONT,
        fontSize: 38,
        fontWeight: 500,
        letterSpacing: "0.02em",
        color: dark ? "#e2e8f0" : INK,
        opacity: o,
        transform: `translateY(${y}px)`,
      }}
    >
      {text}
    </div>
  );
};

/** 画面の録画を入れる枠：角丸・柔らかい影。zoom と origin で見せたい所へゆっくり寄る */
export const SoftFrame: React.FC<{
  children: ReactNode;
  width: number;
  height: number;
  zoom: number;
  originX: number; // 0〜1
  originY: number;
  dark?: boolean;
}> = ({ children, width, height, zoom, originX, originY, dark }) => (
  <div
    style={{
      width,
      height,
      borderRadius: 24,
      overflow: "hidden",
      background: "#fff",
      boxShadow: dark
        ? "0 40px 120px rgba(79,70,229,0.28), 0 0 0 1px rgba(255,255,255,0.08)"
        : "0 30px 80px rgba(15,23,42,0.14), 0 0 0 1px rgba(15,23,42,0.05)",
    }}
  >
    <div
      style={{
        width,
        height,
        transform: `scale(${zoom})`,
        transformOrigin: `${originX * 100}% ${originY * 100}%`,
      }}
    >
      {children}
    </div>
  </div>
);

/** 控えめなマウス：小さな点と、うすい indigo の輪。押すと輪が少し縮む */
export const SoftCursor: React.FC<{ x: number; y: number; pressed: boolean }> = ({ x, y, pressed }) => (
  <div style={{ position: "absolute", left: x, top: y, width: 0, height: 0, zIndex: 20 }}>
    <div
      style={{
        position: "absolute",
        left: -26,
        top: -26,
        width: 52,
        height: 52,
        borderRadius: 999,
        background: "rgba(79,70,229,0.14)",
        transform: `scale(${pressed ? 0.75 : 1})`,
      }}
    />
    <div
      style={{
        position: "absolute",
        left: -7,
        top: -7,
        width: 14,
        height: 14,
        borderRadius: 999,
        background: INK,
        border: "2px solid #fff",
      }}
    />
  </div>
);

const TALK = [
  { who: "鈴木", text: "A 社さん、他社は 8% 引きだと言っています" },
  { who: "佐藤", text: "利益を考えると 5% まで。それ以上は部長に相談で" },
  { who: "田中", text: "では 5% までで決まり。見積書の直しは鈴木さんに" },
  { who: "高橋", text: "保守の料金は、来期の価格表が出てから決めましょう" },
];

export const DRAFT = [
  { kind: "決定", text: "A 社への値引きは 5% まで" },
  { kind: "やること", text: "鈴木さんが金曜までに見積書を直す" },
  { kind: "保留", text: "保守の料金は来期の価格表のあとで" },
];

/**
 * Gemini が下書きを作る場面の仮の画面（1280×760）。色は indigo とグレーだけ。
 * t：この画面の中でのフレーム。press で押し、ready で下書きが出る
 */
export const DraftMock: React.FC<{ t: number; press: number; ready: number }> = ({ t, press, ready }) => {
  const working = t >= press && t < ready;
  const dots = ".".repeat(1 + (Math.floor(t / 7) % 3));
  return (
    <div style={{ width: 1280, height: 700, background: "#f8fafc", fontFamily: FONT, color: INK, position: "relative" }}>
      <div
        style={{
          height: 64,
          background: "#fff",
          borderBottom: `1px solid ${LINE}`,
          display: "flex",
          alignItems: "center",
          gap: 14,
          padding: "0 28px",
          fontSize: 20,
        }}
      >
        <LogoMark size={28} />
        <span style={{ fontWeight: 600 }}>branchat</span>
        <span style={{ color: "#cbd5e1" }}>/</span>
        <span style={{ color: GRAY }}>A 社との商談</span>
        <span style={{ color: "#cbd5e1" }}>/</span>
        <span style={{ fontWeight: 600 }}>値引きをどこまで認めるか</span>
      </div>
      <div style={{ display: "flex", gap: 24, padding: 24 }}>
        <div style={{ flex: 1, background: "#fff", border: `1px solid ${LINE}`, borderRadius: 14, padding: "18px 24px" }}>
          {TALK.map((m) => (
            <div key={m.text} style={{ display: "flex", gap: 14, padding: "12px 0" }}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 999,
                  background: "#f1f5f9",
                  color: GRAY,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 17,
                  fontWeight: 600,
                  flexShrink: 0,
                }}
              >
                {m.who[0]}
              </div>
              <div>
                <div style={{ fontSize: 14, color: GRAY, fontWeight: 600 }}>{m.who}</div>
                <div style={{ fontSize: 19, lineHeight: 1.5 }}>{m.text}</div>
              </div>
            </div>
          ))}
        </div>
        <div
          style={{
            width: 500,
            background: "#fff",
            border: `1px solid ${LINE}`,
            borderRadius: 14,
            padding: 20,
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontSize: 17, color: GRAY }}>決まったことの下書き</span>
            <span style={{ fontSize: 15, color: GRAY }}>
              AI：<span style={{ color: INDIGO, fontWeight: 600 }}>Gemini</span>
            </span>
          </div>
          <div
            style={{
              borderRadius: 10,
              padding: "14px 0",
              textAlign: "center",
              fontSize: 19,
              fontWeight: 600,
              color: "#fff",
              background: working ? "#818cf8" : INDIGO,
            }}
          >
            {working ? `Gemini が読んでいます${dots}` : t >= ready ? "下書きができました" : "決まったことの下書きを作る"}
          </div>
          {DRAFT.map((d, i) => {
            const o = ramp(t, ready + i * 9, ready + i * 9 + 14);
            return (
              <div
                key={d.text}
                style={{
                  opacity: o,
                  transform: `translateY(${(1 - o) * 12}px)`,
                  border: `1px solid ${LINE}`,
                  borderRadius: 10,
                  padding: "14px 16px",
                  display: "flex",
                  gap: 12,
                  alignItems: "center",
                }}
              >
                <span
                  style={{
                    fontSize: 14,
                    fontWeight: 600,
                    padding: "3px 8px",
                    borderRadius: 6,
                    whiteSpace: "nowrap",
                    color: i === 0 ? INDIGO : GRAY,
                    background: i === 0 ? "#eef2ff" : "#f1f5f9",
                  }}
                >
                  {d.kind}
                </span>
                <span style={{ fontSize: 19, fontWeight: 600 }}>{d.text}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/** 下書きの場面のカメラ：全体 → 押す所 → 下書きへゆっくり寄る。マウスの位置も返す */
export const draftCamera = (t: number) => {
  const press = 28;
  const ready = 70;
  // マウス：左下から「下書きを作る」ボタンへ
  const mx = interpolate(t, [0, 24], [620, 1006], { ...clamp, easing: easeOut });
  const my = interpolate(t, [0, 24], [560, 162], { ...clamp, easing: easeOut });
  const zoom = 1 + 0.28 * ramp(t, 60, 150);
  return { press, ready, mx, my, pressed: t >= press && t < press + 5, zoom, originX: 0.98, originY: 0.12 };
};
