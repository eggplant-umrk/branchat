// 本編の 9 場面。大きな文字が語る（案 3）。録画の場面（3・4・5）だけ案 1 の枠と下の字幕。
import { AbsoluteFill, Sequence, useCurrentFrame, interpolate } from "remotion";
import { FONT, GRAY, INDIGO, INK, Subtitle, ramp } from "../samples/common";
import { TalkScreen } from "../scenes/S2Talk";
import { DraftPanel } from "../scenes/S3Draft";
import { MergeMock } from "../scenes/S4Confirm";
import { ProjectMock } from "../scenes/S5List";
import StackDiagram from "../external/StackDiagram";
import { RECORDINGS } from "../recordings";
import { Block, DISPLAY_H, LogoFull, MockCursor, RecFrame, Word } from "./kit";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** 場面の長さ（フレーム）。合わせて 2670 = 89 秒（11/29 夜：営業 → PM の流れの録画に置き換え。switch・history を足し、list を外し、flow を 6 秒に） */
export const V2_DURATION = {
  problem: 300,
  talk: 210,
  draft: 450,
  switch: 180,
  confirm: 210,
  history: 270,
  flow: 180,
  words: 240,
  stack: 240,
  community: 210,
  ending: 180,
} as const;

const Paper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <AbsoluteFill style={{ background: "#fff", fontFamily: FONT }}>{children}</AbsoluteFill>
);

const Note: React.FC<{ at: number; to: number; top: number; children: React.ReactNode }> = ({ at, to, top, children }) => {
  const frame = useCurrentFrame();
  const o = interpolate(frame, [at, at + 12, to - 12, to], [0, 1, 1, 0], clamp);
  return (
    <div style={{ position: "absolute", top, left: 0, right: 0, textAlign: "center", fontSize: 36, color: GRAY, opacity: o }}>
      {children}
    </div>
  );
};

// ① 困りごと（営業）
export const P1Problem: React.FC = () => (
  <Paper>
    <Block from={0} to={80}>
      <Word at={4} size={96}>
        値引きは
      </Word>
      <Word at={14} size={280} color={INDIGO} weight={800}>
        5%
      </Word>
      <Word at={26} size={96}>
        まで。
      </Word>
    </Block>
    <Note at={36} to={80} top={720}>
      ……と、先月の営業チームのチャットのどこかで。
    </Note>
    <Block from={82} to={190} column gap={14}>
      <div style={{ display: "flex", gap: 40 }}>
        <Word at={86} size={120}>
          誰が？
        </Word>
        <Word at={98} size={120}>
          いつ？
        </Word>
      </div>
      <Word at={112} size={150} color={INDIGO} weight={800}>
        決めたっけ？
      </Word>
    </Block>
    <Block from={192} to={300} gap={40}>
      <Word at={196} size={150}>
        言った。
      </Word>
      <Word at={212} size={150} color={INDIGO} weight={800}>
        言わない。
      </Word>
    </Block>
    <Note at={232} to={300} top={720}>
      流れていくチャットには、決まったことが残らない。
    </Note>
  </Paper>
);

const TALK_LINES = [
  { who: "鈴木", text: "他社は 8% 引きだそうです" },
  { who: "佐藤", text: "5% まで。越えたら部長に相談で" },
  { who: "田中", text: "では 5% までで決まり" },
];

// ② 話し合い
export const P2Talk: React.FC = () => {
  const frame = useCurrentFrame();
  const lift = ramp(frame, 84, 104);
  return (
    <Paper>
      <div style={{ position: "absolute", left: 0, right: 0, top: 440 - lift * 300, transform: `scale(${1 - lift * 0.3})` }}>
        <Block from={0} to={V2_DURATION.talk} top={0}>
          <Word at={4} size={110}>
            議題ごとに
          </Word>
          <Word at={18} size={110} color={INDIGO} weight={800}>
            「話し合い」
          </Word>
          <Word at={32} size={110}>
            を分ける。
          </Word>
        </Block>
      </div>
      <div style={{ position: "absolute", top: 380, left: 0, right: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 30 }}>
        {TALK_LINES.map((m, i) => {
          const o = ramp(frame, 108 + i * 18, 124 + i * 18) * interpolate(frame, [V2_DURATION.talk - 12, V2_DURATION.talk], [1, 0], clamp);
          return (
            <div
              key={m.text}
              style={{
                opacity: o,
                transform: `translateY(${(1 - ramp(frame, 108 + i * 18, 124 + i * 18)) * 20}px)`,
                display: "flex",
                gap: 28,
                alignItems: "baseline",
                width: 1100,
                borderLeft: `6px solid ${i === 2 ? INDIGO : "#e2e8f0"}`,
                paddingLeft: 30,
              }}
            >
              <span style={{ fontSize: 34, color: GRAY, width: 90 }}>{m.who}</span>
              <span style={{ fontSize: 54, fontWeight: 600, color: INK }}>{m.text}</span>
            </div>
          );
        })}
      </div>
    </Paper>
  );
};

/** 録画の場面の共通の形：上に短い大きな文字（intro）、そのあと枠と下の字幕 */
const RecScene: React.FC<{
  intro: React.ReactNode;
  introTo: number;
  frameFrom: number;
  total: number;
  label?: React.ReactNode;
  subtitle: string;
  children: React.ReactNode;
}> = ({ intro, introTo, frameFrom, total, label, subtitle, children }) => {
  const frame = useCurrentFrame();
  return (
    <Paper>
      {introTo > 0 && (
        <Block from={0} to={introTo}>
          {intro}
        </Block>
      )}
      {label && (
        <div
          style={{
            position: "absolute",
            top: 56,
            left: 0,
            right: 0,
            textAlign: "center",
            fontSize: 30,
            color: GRAY,
            opacity: ramp(frame, frameFrom, frameFrom + 16),
          }}
        >
          {label}
        </div>
      )}
      <Sequence from={frameFrom}>
        <div style={{ position: "absolute", left: 0, right: 0, top: 118, display: "flex", justifyContent: "center", height: DISPLAY_H }}>
          {children}
        </div>
      </Sequence>
      <Subtitle text={subtitle} from={frameFrom + 8} to={total} />
    </Paper>
  );
};

// ③ Gemini が下書き（録画の枠）
export const P3Draft: React.FC = () => (
  <RecScene
    total={V2_DURATION.draft}
    introTo={72}
    frameFrom={64}
    intro={
      <>
        <Word at={4} size={150} color={INDIGO} weight={800}>
          Gemini
        </Word>
        <Word at={16} size={110}>
          が
        </Word>
        <Word at={26} size={110}>
          読んで、
        </Word>
      </>
    }
    label={
      <>
        AI：<span style={{ color: INDIGO, fontWeight: 600 }}>Gemini</span>
      </>
    }
    subtitle="営業が議事録の話し合いから Gemini に下書きを作らせ、「確かめてもらう」を押す。"
  >
    <RecFrame
      durationFrames={V2_DURATION.draft - 64}
      source={RECORDINGS.draft}
      focusFrom={150}
      focusTo={260}
      mockKeys={[
        { at: 0, box: null },
        { at: 270, box: null },
        // 右の「決まったことの下書き」を中央に、切れない大きさで
        { at: 360, box: { x: 996, y: 80, w: 640, h: 500 } },
      ]}
      mock={
        <>
          <TalkScreen right={<DraftPanel />} />
          <MockCursor
            points={[
              { at: 0, x: 700, y: 560 },
              { at: 80, x: 1316, y: 128 },
              { at: 300, x: 1316, y: 128 },
              { at: 380, x: 1560, y: 470 },
            ]}
            clicks={[90]}
          />
        </>
      }
    />
  </RecScene>
);

// ④ 確かめて、反映する（録画の枠）
export const P4Confirm: React.FC = () => (
  <RecScene
    total={V2_DURATION.confirm}
    introTo={64}
    frameFrom={56}
    intro={
      <>
        <Word at={4} size={110}>
          確かめて、押すのは
        </Word>
        <Word at={20} size={150} color={INDIGO} weight={800}>
          人。
        </Word>
      </>
    }
    subtitle="PM（管理する人）が中身を確かめて、「反映する」を押す。"
  >
    <RecFrame
      durationFrames={V2_DURATION.confirm - 56}
      source={RECORDINGS.confirm}
      focusFrom={20}
      focusTo={90}
      mockKeys={[
        { at: 0, box: null },
        { at: 30, box: null },
        // 反映のお願いのカード全体を中央に
        { at: 100, box: { x: 230, y: 90, w: 1180, h: 600 } },
      ]}
      mock={
        <>
          <MergeMock />
          <MockCursor
            points={[
              { at: 0, x: 700, y: 330 },
              { at: 100, x: 1250, y: 574 },
              { at: 150, x: 1250, y: 574 },
              { at: 182, x: 1100, y: 460 },
            ]}
            clicks={[110, 190]}
          />
        </>
      }
    />
  </RecScene>
);

// ③' 視点の切り替え（録画の枠）：ヘッダーの「視点：営業｜PM」と表示名「営業（あなた）」→「PM（あなた）」に寄る
export const P3bSwitch: React.FC = () => (
  <RecScene
    total={V2_DURATION.switch}
    introTo={0}
    frameFrom={0}
    intro={null}
    label={
      <>
        視点：営業 → <span style={{ color: INDIGO, fontWeight: 700 }}>PM</span>
      </>
    }
    subtitle="ヘッダーの「視点」で、営業から PM（反映する側）に切り替える。"
  >
    <RecFrame
      durationFrames={V2_DURATION.switch}
      source={RECORDINGS.switch}
      focusFrom={0}
      focusTo={30}
      mockKeys={[{ at: 0, box: null }]}
      mock={<MergeMock />}
    />
  </RecScene>
);

// ⑤ 変わった記録（録画の枠）：いつ・誰が・どの話し合いから
export const P5History: React.FC = () => (
  <RecScene
    total={V2_DURATION.history}
    introTo={0}
    frameFrom={0}
    intro={null}
    subtitle="変わった記録に、いつ・誰が・どの話し合いから決めたかが残る。"
  >
    <RecFrame
      durationFrames={V2_DURATION.history}
      source={RECORDINGS.history}
      focusFrom={30}
      focusTo={120}
      mockKeys={[{ at: 0, box: null }]}
      mock={<ProjectMock />}
    />
  </RecScene>
);

// ⑤' 流れの図：git の進め方（ブランチ → プルリクエスト → レビュー・マージ → main と履歴）を、ふだんの言葉で
// 大きな文字には git の言葉を出さない（次の場面の声「ブランチやマージといった、むずかしい言葉は使いません」と食い違わないため）。
// git の言葉は各箱の下に小さく灰色で添えるだけ
const FLOW_STEPS: { title: string; sub: string; git: string; who?: { role: string; note: string } }[] = [
  { title: "話し合いを分ける", sub: "議題ごとに", git: "ブランチ" },
  { title: "反映のお願い", sub: "AI が下書き", git: "プルリクエスト", who: { role: "営業", note: "出す人" } },
  { title: "確かめて反映する", sub: "別の人が確かめる", git: "レビュー・マージ", who: { role: "PM", note: "反映する人" } },
  { title: "決まったこと", sub: "変わった記録も残る", git: "main・履歴" },
];
const FLOW_AT = (i: number) => 14 + i * 16;

const PersonIcon: React.FC<{ color: string }> = ({ color }) => (
  <svg width={40} height={40} viewBox="0 0 40 40">
    <circle cx={20} cy={13} r={8} fill={color} />
    <path d="M5 38c0-9 6.7-15 15-15s15 6 15 15z" fill={color} />
  </svg>
);

export const P5bFlow: React.FC = () => {
  const frame = useCurrentFrame();
  const total = V2_DURATION.flow;
  const out = interpolate(frame, [total - 12, total], [1, 0], clamp);
  const BOX_W = 360;
  const GAP = 70;
  const rowW = BOX_W * 4 + GAP * 3;
  const left0 = (1920 - rowW) / 2;
  const lastOn = ramp(frame, FLOW_AT(3), FLOW_AT(3) + 14);
  return (
    <Paper>
      <div style={{ opacity: out, position: "absolute", inset: 0 }}>
        <div style={{ position: "absolute", top: 110, left: 0, right: 0, display: "flex", justifyContent: "center" }}>
          <Word at={4} size={76}>
            話し合いから、決まったことへ。
          </Word>
        </div>
        {FLOW_STEPS.map((st, i) => {
          const at = FLOW_AT(i);
          const o = ramp(frame, at, at + 14);
          const last = i === FLOW_STEPS.length - 1;
          const x = left0 + i * (BOX_W + GAP);
          return (
            <div key={st.title}>
              <div
                style={{
                  position: "absolute",
                  left: x,
                  top: 300,
                  width: BOX_W,
                  height: 250,
                  boxSizing: "border-box",
                  borderRadius: 20,
                  border: `2px solid ${last ? INDIGO : "#e2e8f0"}`,
                  background: last ? `rgba(79,70,229,${0.08 * lastOn})` : "#fff",
                  boxShadow: "0 12px 32px rgba(15,23,42,0.06)",
                  opacity: o,
                  transform: `translateY(${(1 - o) * 24}px)`,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 14,
                  fontFamily: FONT,
                }}
              >
                <div style={{ height: 44, display: "flex", alignItems: "center", gap: 10 }}>
                  {st.who && (
                    <>
                      <PersonIcon color={i === 2 ? INDIGO : GRAY} />
                      <span style={{ fontSize: 30, fontWeight: 700, color: i === 2 ? INDIGO : INK }}>{st.who.role}</span>
                      <span style={{ fontSize: 24, color: GRAY }}>（{st.who.note}）</span>
                    </>
                  )}
                </div>
                <div style={{ fontSize: 40, fontWeight: 800, color: last ? INDIGO : INK, letterSpacing: "-0.01em" }}>{st.title}</div>
                <div style={{ fontSize: 28, color: GRAY }}>{st.sub}</div>
              </div>
              <div
                style={{
                  position: "absolute",
                  left: x,
                  top: 568,
                  width: BOX_W,
                  textAlign: "center",
                  fontFamily: FONT,
                  fontSize: 22,
                  color: "#94a3b8",
                  opacity: o,
                }}
              >
                {st.git}
              </div>
              {i > 0 && (
                <div
                  style={{
                    position: "absolute",
                    left: x - GAP,
                    top: 300 + 125 - 30,
                    width: GAP,
                    textAlign: "center",
                    fontFamily: FONT,
                    fontSize: 48,
                    color: "#a5b4fc",
                    opacity: ramp(frame, at - 6, at + 6),
                  }}
                >
                  →
                </div>
              )}
            </div>
          );
        })}
        <div style={{ position: "absolute", top: 700, left: 0, right: 0, display: "flex", justifyContent: "center", gap: 12, alignItems: "baseline" }}>
          <Word at={FLOW_AT(3) + 22} size={72} color={INDIGO} weight={800}>
            いつ・誰が・なぜ変えたか
          </Word>
          <Word at={FLOW_AT(3) + 30} size={72}>
            が残る。
          </Word>
        </div>
      </div>
      <Subtitle text="出す人と、確かめて反映する人を分ける。エンジニアの仕事の進め方を、ふだんの言葉に。" from={12} to={total} />
    </Paper>
  );
};

const PAIRS = [
  { from: "ブランチ", to: "話し合い" },
  { from: "マージ", to: "反映する" },
  { from: "プルリクエスト", to: "反映のお願い" },
];

// ⑥ だれでも使える（git の言葉なし）
export const P6Words: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <Paper>
      <div style={{ position: "absolute", top: 130, left: 0, right: 0, display: "flex", justifyContent: "center" }}>
        <Word at={4} size={84}>
          むずかしい言葉は、使わない。
        </Word>
      </div>
      <div style={{ position: "absolute", top: 340, left: 0, right: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 46 }}>
        {PAIRS.map((p, i) => {
          const at = 30 + i * 36;
          const o = ramp(frame, at, at + 14);
          const strike = ramp(frame, at + 14, at + 26);
          return (
            <div key={p.from} style={{ display: "flex", alignItems: "baseline", gap: 44, opacity: o, width: 1300 }}>
              <span style={{ fontSize: 56, color: "#94a3b8", width: 520, textAlign: "right" }}>
                <span style={{ position: "relative", display: "inline-block" }}>
                  {p.from}
                  <span
                    style={{ position: "absolute", left: 0, top: "55%", height: 4, width: `${strike * 100}%`, background: "#94a3b8" }}
                  />
                </span>
              </span>
              <span style={{ fontSize: 56, color: "#cbd5e1" }}>→</span>
              <Word at={at + 22} size={96} color={INDIGO} weight={800}>
                {p.to}
              </Word>
            </div>
          );
        })}
      </div>
      <Note at={170} to={240} top={900}>
        git を知らない人でも、ふだんの言葉で使える。
      </Note>
    </Paper>
  );
};

// ⑦ 仕組みの図
export const P7Stack: React.FC = () => {
  const frame = useCurrentFrame();
  const o = ramp(frame, 20, 40);
  const SCALE = 1.12;
  return (
    <Paper>
      <div style={{ position: "absolute", top: 40, left: 0, right: 0, display: "flex", justifyContent: "center", gap: 20, alignItems: "baseline" }}>
        <Word at={2} size={110} color={INDIGO} weight={800}>
          Gemini
        </Word>
        <Word at={12} size={80}>
          で動いています。
        </Word>
      </div>
      <div style={{ position: "absolute", top: 210, left: 0, right: 0, display: "flex", justifyContent: "center", opacity: o }}>
        <div
          style={{
            width: 1000 * SCALE,
            height: 620 * SCALE,
            borderRadius: 24,
            overflow: "hidden",
            boxShadow: "0 30px 80px rgba(15,23,42,0.12), 0 0 0 1px rgba(15,23,42,0.05)",
            transform: `translateY(${(1 - o) * 20}px)`,
          }}
        >
          <div style={{ width: 1000, transform: `scale(${SCALE})`, transformOrigin: "top left" }}>
            <StackDiagram />
          </div>
        </div>
      </div>
    </Paper>
  );
};

// ⑧ PTA・自治会・サークルの役員会でも
export const P8Community: React.FC = () => (
  <Paper>
    <Block from={0} to={84} column gap={10}>
      <Word at={4} size={96}>
        PTA・自治会・サークルの
      </Word>
      <Word at={18} size={130} color={INDIGO} weight={800}>
        役員会でも。
      </Word>
    </Block>
    <Block from={86} to={140}>
      <Word at={90} size={110} color={GRAY} weight={600}>
        「去年、何を決めたっけ？」
      </Word>
    </Block>
    <Block from={142} to={210} column gap={10}>
      <Word at={146} size={84}>
        人が替わっても、
      </Word>
      <Word at={156} size={84}>
        決まったことと根拠が
      </Word>
      <Word at={168} size={130} color={INDIGO} weight={800}>
        引き継がれる。
      </Word>
    </Block>
  </Paper>
);

// ⑨ 終わり
export const P9Ending: React.FC = () => {
  const frame = useCurrentFrame();
  const a = ramp(frame, 0, 20);
  const b = ramp(frame, 18, 34);
  const c = ramp(frame, 32, 48);
  return (
    <Paper>
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
        <div style={{ opacity: a, transform: `translateY(${(1 - a) * 20}px)` }}>
          <LogoFull height={150} />
        </div>
        <div style={{ marginTop: 56, fontSize: 48, color: INK, opacity: b, fontWeight: 500 }}>https://branchat.lolipop-now.app</div>
        <div style={{ marginTop: 40, fontSize: 36, color: GRAY, opacity: c }}>
          Google の <span style={{ color: INDIGO, fontWeight: 700 }}>Gemini</span> で動いています
        </div>
      </div>
    </Paper>
  );
};
