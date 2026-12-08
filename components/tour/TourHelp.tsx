"use client";

// ヘッダーの「使い方を見る」と、使い方の案内（スポットライト型の吹き出し）。
// UserMenu の左に置く（どの画面のヘッダーにも UserMenu があるので、案内もどの画面でも続く）。
// - デモの人がプロジェクトの画面を開いて、まだ最後まで終えていなければ、自動で始まる（DemoEntry が決める）
// - 「使い方を見る」を押すと、いつでも最初から見直せる。飛ばしたあとも出し続ける（狭い幅では「使い方」）
// - 歩みのあいだは画面全体を薄いグレーで覆い、指す先だけを切り抜いて明るく見せる（第6周 T4）
//   - 指す先はそのまま押せる。ほかの所を押しても覆いは残し、指す先を軽く揺らして「ここ」を示す
//     （動きを減らす設定のときは揺らさず、枠を太くする）
//   - 吹き出しは指す先のすぐ横（上下左右の入る所。狭い画面では真上か真下）に、指す先を指す矢印を付けて出す
//   - 狭い画面で中身を確かめる歩み（dockNarrow）は、吹き出しを画面の下に固定して中身を隠さない（第8周）
// - 「飛ばす」・Esc で終われる。飛ばしたら「あとで右上の『使い方を見る』（狭い幅では『使い方』）からいつでも見られます」と一言出す
// - 「使い方を見る」は、どの画面で押しても、プロジェクトの画面へ移ってから 1 歩目を出す（受け入れ第6周）
// - 押す所が画面の外へ出たら、吹き出しを画面の端に残して「案内の場所へ戻る」を出す
// - 押す所が画面の外へ出たら、吹き出しを画面の下の小さな 1 行にたたむ（中身を隠さない。第7周 T5）
// - 最後の歩みは見せるだけ。プロジェクトの画面の決まったことの一覧の「いま載った」項目を切り抜いて見せ、「閉じる」・Esc で終わる
//   2 人の流れで反映する側の視点なら、主ボタンは「{member}に戻る」（押すと出す側に切り替わり、同じ画面で「戻りました」を出す。第8周 G1）
// - 第7周 T5：歩みは本筋の 1 周（tourSteps.ts の先頭）。2 人の流れでは視点の切り替えで画面が読み込み直されるが、
//   歩みは localStorage に覚えているので続きから出る

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  DEFAULT_ROLE_NAMES,
  BUBBLE_GAP,
  NARROW_WIDTH,
  PREFER_WAIT_MS,
  bubbleBody,
  chooseFlow,
  closeLabel,
  dockCenterX,
  elsewhereText,
  endsAfterReturn,
  fillRoles,
  finishAction,
  stepNote,
  isProjectTopPath,
  labelFromText,
  nextTourState,
  projectIdFromPath,
  RETURN_MEMBER_LABEL,
  restartDestination,
  scrollDeltaFor,
  scrollForRoom,
  shouldAutoStart,
  stepBodySource,
  stepCounter,
  stepsOf,
  topBelowNotice,
  tourSelector,
  type BubbleSide,
  type RoleNames,
  type TourFlow,
  type TourPerspective,
  type TourStep,
} from "./tourSteps";
import { useTourState, writeTourState } from "./tourStore";
import { aboveKeyboardStyle, keyboardVisibleArea, placeBubbleVisible, type VisibleArea } from "./visibleArea";
import { clipRing, insetRing } from "./ringRect";
import { branchIdOfMergePath, readSampleDraftNote, sampleAwareText } from "./sampleDraft";
import { DEMO_PROJECT_STORAGE_KEY } from "@/components/demo/demoScene";
import { canSwitch, currentPerspective, perspectiveLabels } from "@/components/demo/demoPerspective";
import { createClient } from "@/lib/supabase/client";
import { readDemoSessions, switchPerspective } from "@/components/demo/demoSessions";
import { useWordMode, useWords } from "@/lib/useWords";
import type { WordMode } from "@/lib/words";
import { clearJustPlaced } from "@/components/project/justPlaced";

/** 飛ばしたときの一言を出しておく時間（ms） */
const SKIP_NOTICE_MS = 6000;
/** 吹き出しを画面の下に固定する歩みで、押す所を動かす先（画面の高さの割合） */
const DOCK_VIEW_RATIO = 0.22;

/**
 * 「押したら次へ」（present）の歩みで、押す所を実際に見せた歩み（このタブの中だけ）。
 * 見せる前に次の画面の部品が見つかっても進めない（話し合いの画面で「使い方を見る」を押すと、
 * 1 歩目を見せる前に「下書きを作る」が見つかって 2 歩目へ飛んでいた。受け入れ第6周）
 */
let shownStep = -1;

/**
 * 指す先を画面の中へ動かす（押す所が画面の真ん中より少し下に来るだけ動かす）。
 * dock（狭い画面で吹き出しを画面の下に固定する歩み）は、押す所を画面の上のほうへ（下の中身と吹き出しの場所を空ける）
 */
function bringIntoView(el: HTMLElement, smooth: boolean, dock = false) {
  const r = el.getBoundingClientRect();
  const behavior: ScrollBehavior = smooth && !reducedMotion() ? "smooth" : "auto";
  const root = document.scrollingElement ?? document.documentElement;
  // 画面ごと動く画面は、画面を動かす。中の枠だけが動く画面（話し合いの画面）は、その枠の中で動かす
  if (root.scrollHeight > window.innerHeight + 1) {
    // キーボードが出ているときは、見えている所の中へ動かす
    const area = keyboardVisibleArea(window.innerHeight, window.visualViewport) ?? { top: 0, bottom: window.innerHeight };
    const target = { top: r.top - area.top, height: r.height };
    const ratio = dock && window.innerWidth < NARROW_WIDTH ? DOCK_VIEW_RATIO : undefined;
    window.scrollBy({ top: scrollDeltaFor(target, area.bottom - area.top, ratio), behavior });
  } else {
    el.scrollIntoView({ block: "center", behavior });
  }
}

/** 見えているヘッダーが画面の上へ隠れていたら、ヘッダーが見える所まで戻す（飛ばしたあとの一言で「右上」を見せる） */
function revealHeader() {
  const header = Array.from(document.querySelectorAll("header")).find((h) => h.getClientRects().length > 0);
  if (header && header.getBoundingClientRect().top < 0) {
    window.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" });
  }
}

/** 一覧などで、開けるプロジェクトの画面へのリンクの先頭 */
function firstProjectHref(): string | null {
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href^="/projects/"]'));
  for (const a of links) {
    const href = a.getAttribute("href") ?? "";
    if (/^\/projects\/[^/?#]+\/?$/.test(href) && a.getClientRects().length > 0) return href;
  }
  return null;
}

function readDemoProjectId(): string | null {
  try {
    return window.localStorage.getItem(DEMO_PROJECT_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** いまの人の、案内の流れ・視点・役割の名前（デモの 2 つのセッションから読む） */
function readTourContext(
  isDemo: boolean,
  userId: string,
): { flow: TourFlow; perspective: TourPerspective | null; names: RoleNames } {
  const sessions = readDemoSessions();
  const labels = perspectiveLabels(sessions.scene);
  const pair = isDemo && canSwitch(sessions, userId) && labels !== null;
  return {
    flow: chooseFlow(isDemo, pair),
    perspective: pair ? currentPerspective(sessions, userId) : null,
    names: pair && labels ? labels : DEFAULT_ROLE_NAMES,
  };
}

/**
 * 出す側（営業・役員）の視点に切り替えて、画面を読み込み直す（使い方を最初から見るとき。第8周 F12）。
 * 切り替えられなければ、いまの視点のまま進む（視点の切り替えは上のボタンからできる）
 */
/**
 * 案内を終える（「終わった」と覚える）。最後の歩みの間だけ残していた一覧の「いま載った」の札も消す
 * （閉じたあとにプロジェクトの画面へ戻ったとき、もう一度「いま載った」と出さない）
 */
function finishTour(pathname: string | null) {
  writeTourState({ status: "done" });
  const projectId = projectIdFromPath(pathname);
  if (projectId) clearJustPlaced(projectId);
}

/**
 * 最後の歩みの「{member}に戻る」：出す側の視点に切り替えて、同じ画面を読み込み直す（ヘッダーの視点の切り替えと同じ）。
 * 切り替えられなければ false
 */
async function returnToMember(): Promise<boolean> {
  try {
    if (await switchPerspective(createClient(), "member")) {
      window.location.reload();
      return true;
    }
  } catch {
    // 下へ
  }
  return false;
}

async function switchToMember(dest: string | null, push: (href: string) => void): Promise<void> {
  try {
    if (await switchPerspective(createClient(), "member")) {
      // 画面のデータ・ログイン中の人を出す側で読み直す（歩みは覚えているので 1 歩目から出る）
      if (dest) window.location.assign(dest);
      else window.location.reload();
      return;
    }
  } catch {
    // 下へ（いまの視点のまま 1 歩目を出す）
  }
  if (dest) push(dest);
}

export function TourHelp({ isDemo, userId }: { isDemo: boolean; userId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const { state, loaded } = useTourState();
  const [notice, setNotice] = useState(false);

  useEffect(() => {
    if (loaded && shouldAutoStart(state, isDemo, pathname)) {
      writeTourState({ status: "active", step: 0, flow: readTourContext(isDemo, userId).flow });
    }
  }, [loaded, state, isDemo, pathname, userId]);

  // 2 人の流れの最後の歩み：元の視点（出す側）に戻ったあと、変わった記録の画面の外へ移ったら案内を終える
  // （閉じずにプロジェクトの画面へ戻ると、もう一度変わった記録の画面へ誘っていた。第8周）
  useEffect(() => {
    if (!loaded || state?.status !== "active") return;
    if (endsAfterReturn(state, readTourContext(isDemo, userId).perspective, pathname)) {
      finishTour(pathname);
    }
  }, [loaded, state, isDemo, pathname, userId]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(false), SKIP_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  function restart() {
    setNotice(false);
    shownStep = -1;
    // どの画面で押しても、1 歩目の押す所があるプロジェクトの画面で始める
    const dest = isProjectTopPath(pathname)
      ? null
      : restartDestination(pathname, { demoProjectId: isDemo ? readDemoProjectId() : null, firstProjectHref: firstProjectHref() });
    const context = readTourContext(isDemo, userId);
    writeTourState({ status: "active", step: 0, flow: context.flow });
    // 2 人の流れは出す側（営業・役員）から始まる。反映する側（PM・会長）の視点で押したら、出す側に戻してから 1 歩目を出す
    // （PM のまま「まず営業として…」が出ていた。戻すのは視点の切り替えと同じで、いつでも切り替え直せる。第8周 F12）
    if (context.perspective === "owner") {
      void switchToMember(dest, (href) => router.push(href));
      return;
    }
    if (dest) router.push(dest);
  }

  const active = loaded && state?.status === "active" ? state : null;

  return (
    <>
      <button
        type="button"
        onClick={restart}
        aria-label="使い方を見る"
        data-testid="tour-help"
        data-glow={notice ? "true" : undefined}
        className={`h-11 shrink-0 whitespace-nowrap rounded-md border border-indigo-300 bg-indigo-50 px-2 py-1 text-sm sm:h-auto sm:px-2.5 font-medium text-indigo-700 hover:bg-indigo-100 ${
          notice ? "ring-2 ring-indigo-500 ring-offset-2 motion-safe:animate-pulse" : ""
        }`}
      >
        <span className="sm:hidden">使い方</span>
        <span className="hidden sm:inline">使い方を見る</span>
      </button>
      {notice &&
        createPortal(
          <SkipNotice />,
          document.body,
        )}
      {active &&
        createPortal(
          <TourBubble
            key={`${active.flow}-${active.step}`}
            index={active.step}
            flow={active.flow}
            step={stepsOf(active.flow)[active.step]}
            context={readTourContext(isDemo, userId)}
            projectId={projectIdFromPath(pathname)}
            pathname={pathname}
            onNext={() => writeTourState(nextTourState(active))}
            onSkip={() => {
              writeTourState({ status: "skipped" });
              setNotice(true);
              revealHeader();
            }}
            onClose={() => finishTour(pathname)}
            onReturnMember={returnToMember}
          />,
          document.body,
        )}
    </>
  );
}

/** 画面の下に固定された部品（話し合いの入力欄・議事録の取り込みの下の帯） */
const BOTTOM_BARS = `${tourSelector("composer")}, [data-bottom-bar]`;
/** 飛ばしたときの一言の、画面の端からの空き（px） */
const NOTICE_MARGIN = 16;

/** 飛ばしたときの一言の、画面の下からの空き：下に固定された部品があれば、そのすぐ上 */
function noticeBottom(): number {
  const tops = Array.from(document.querySelectorAll(BOTTOM_BARS))
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.height > 0 && r.top < window.innerHeight && r.bottom > window.innerHeight - 80)
    .map((r) => window.innerHeight - r.top + 8);
  return Math.max(NOTICE_MARGIN, ...tops);
}

/**
 * 飛ばしたときの一言。スマホは画面の下、広い画面は右下（上に出すと、ヘッダーや開いたメニューの押す所に重なった）。
 * 出ている間も下の物を押せるよう、押す操作は素通りにする
 */
function SkipNotice() {
  const [bottom, setBottom] = useState(noticeBottom);
  useEffect(() => {
    const update = () => setBottom(noticeBottom());
    // 入力欄の高さは書いた文の長さで変わる
    const ro = new ResizeObserver(update);
    document.querySelectorAll(BOTTOM_BARS).forEach((el) => ro.observe(el));
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, []);
  return (
    <div
      role="status"
      data-testid="tour-skip-notice"
      style={{ bottom }}
      className="pointer-events-none fixed inset-x-4 z-[62] rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 shadow-lg sm:left-auto sm:right-4 sm:w-80"
    >
      あとで右上の
      <span className="sm:hidden">「使い方」</span>
      <span className="hidden sm:inline">「使い方を見る」</span>
      からいつでも見られます
    </div>
  );
}

type Rect = { top: number; left: number; width: number; height: number };

/** 初めて出す前に、指す先の場所が動かないことを確かめる時間（ms） */
const SETTLE_MS = 250;
/** 出ている間に、場所を測り直す間隔（ms）。何の合図も起きないずれ（画像・フォントの読み込みなど）に気づくため */
const REMEASURE_MS = 300;
/** 切り抜きの、指す先からのはみ出し（px） */
const SPOT_PAD = 6;
/** 覆いの色（薄いグレー） */
const DIM = "rgba(15, 23, 42, 0.55)";
const RING = "0 0 0 3px rgb(99, 102, 241), 0 0 0 8px rgba(129, 140, 248, 0.4)";
const RING_STRONG = "0 0 0 5px rgb(79, 70, 229), 0 0 0 13px rgba(129, 140, 248, 0.6)";

/**
 * 読み込み中の骨組み（aria-busy="true"）が見えているか。
 * Next.js 16 は前に開いた画面を隠して残すので、隠れているもの（大きさが無いもの）は数えない
 */
function loadingVisible(): boolean {
  return Array.from(document.querySelectorAll<HTMLElement>('[aria-busy="true"]')).some(
    (el) => el.getClientRects().length > 0,
  );
}

function sameRect(a: Rect | null, b: Rect | null): boolean {
  if (a === null || b === null) return a === b;
  return a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height;
}

function reducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const SHAKE: Keyframe[] = [
  { transform: "translateX(0)" },
  { transform: "translateX(-5px)" },
  { transform: "translateX(5px)" },
  { transform: "translateX(-3px)" },
  { transform: "translateX(3px)" },
  { transform: "translateX(0)" },
];

/** 矢印（三角）：吹き出しの、指す先に向いた縁に付ける */
function Arrow({ side, offset }: { side: BubbleSide; offset: number }) {
  const base = "pointer-events-none absolute h-3 w-3 rotate-45 border-slate-200 bg-white";
  const style: React.CSSProperties = {};
  let cls = base;
  if (side === "bottom") {
    style.top = -7;
    style.left = offset - 6;
    cls += " border-l border-t";
  } else if (side === "top") {
    style.bottom = -7;
    style.left = offset - 6;
    cls += " border-r border-b";
  } else if (side === "right") {
    style.left = -7;
    style.top = offset - 6;
    cls += " border-l border-b";
  } else {
    style.right = -7;
    style.top = offset - 6;
    cls += " border-r border-t";
  }
  return <span aria-hidden="true" data-testid="tour-arrow" className={cls} style={style} />;
}

/**
 * セレクタに合う部品のうち、見えているもの（無ければ最初のもの）。
 * Next.js 16 は前に開いた画面を隠して残すので、隠れている同じ部品を指さないようにする
 */
function findVisible(selector: string): HTMLElement | null {
  const all = Array.from(document.querySelectorAll<HTMLElement>(selector));
  return all.find((el) => el.getClientRects().length > 0) ?? all[0] ?? null;
}

/** 押す所が画面の外のとき、画面の下に出す小さな 1 行の高さの目安（下の余白に使う） */
const COMPACT_SPACE = 96;
/** 狭い画面で吹き出しを画面の下に固定するときの、画面の端からの空き（px） */
const DOCK_MARGIN = 8;

function TourBubble({
  index,
  flow,
  step,
  context,
  projectId,
  pathname,
  onNext,
  onSkip,
  onClose,
  onReturnMember,
}: {
  index: number;
  flow: TourFlow;
  step: TourStep;
  /** いまの視点と役割の名前（文の {member}・{owner}、視点で変わる本文） */
  context: { perspective: TourPerspective | null; names: RoleNames };
  projectId: string | null;
  /** 今の画面のパス（指す部品が無いときの一言を、画面と画面の中身で選ぶ） */
  pathname: string | null;
  onNext: () => void;
  onSkip: () => void;
  onClose: () => void;
  /** 最後の歩みの「{member}に戻る」（出す側に切り替える。切り替えられなければ false） */
  onReturnMember: () => Promise<boolean>;
}) {
  const [rect, setRect] = useState<Rect | null>(null);
  // 吹き出しの文も画面と同じ言葉にする（エンジニアモード）。押す物の名前（{label}）は画面の文字をそのまま使う
  const t = useWords();
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  // 画面の下に固定する吹き出しの、横の真ん中（px）。プロジェクトの画面では決まったことの列の真ん中（dockCenterX）
  const [dockX, setDockX] = useState<number | null>(null);
  // キーボードが出ているときの、見えている所（出ていなければ null）
  const [visible, setVisible] = useState<VisibleArea | null>(null);
  // 押す所の下に出ている知らせ（step.keepClear）と、押す所の下の端から知らせの下の端までの高さ（無ければ null・0）
  const [notice, setNotice] = useState<HTMLElement | null>(null);
  const [noticeBelow, setNoticeBelow] = useState(0);
  const [missingLong, setMissingLong] = useState(false);
  const [bubbleHeight, setBubbleHeight] = useState(160);
  // 吹き出しの高さを 1 度でも測れたか（makeRoom で画面を動かす量は、測った高さで決める）
  const [bubbleMeasured, setBubbleMeasured] = useState(false);
  // 押す物の名前（指す先の画面の文字）。初めて見つけたときの文字で決める（押したあと「作っています…」に変わっても変えない）。
  // 言葉のモード（エンジニアモード）が変わったら、読み直す
  const [labelRead, setLabelRead] = useState<{ mode: WordMode; text: string | null } | null>(null);
  const label = labelRead?.text ?? null;
  // もう一つの指す先（step.alt）を指しているか
  const [usingAlt, setUsingAlt] = useState(false);
  // ほかの所を押した回数（動きを減らす設定のときは、少しの間だけ枠を太くする）
  const [nudges, setNudges] = useState(0);
  const [strong, setStrong] = useState(false);
  // 指す部品が今の画面に無いときの一言（画面と、画面にある部品で選ぶ。部品はあとから出るので測るたびに選び直す）
  const [elsewhere, setElsewhere] = useState(() => elsewhereText(step, pathname));
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const spotRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const targetRef = useRef<HTMLElement | null>(null);
  const scrolled = useRef(false);
  const advanced = useRef(false);
  const focused = useRef(false);
  const remeasureRef = useRef<(() => void) | null>(null);
  const onNextRef = useRef(onNext);
  const onSkipRef = useRef(onSkip);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onNextRef.current = onNext;
    onSkipRef.current = onSkip;
    onCloseRef.current = onClose;
  });
  const isFinish = step.advance.kind === "finish";
  // 最後の歩みの主ボタン：2 人の流れで反映する側の視点なら「{member}に戻る」、それ以外は「閉じる」
  const finish = finishAction(flow, index, context.perspective);
  const [wordMode] = useWordMode();
  const [returning, setReturning] = useState(false);
  const [returnError, setReturnError] = useState(false);

  // 指す部品を探して、場所を測る（読み込み・描き直し・スクロール・大きさの変化のたびに）
  useEffect(() => {
    let frame = 0;
    let missingTimer: ReturnType<typeof setTimeout> | null = null;
    // 初めて出すまでの、場所が落ち着くのを待つための覚え
    let shownOnce = false;
    let pendingKey = "";
    let pendingSince = 0;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    const startedAt = Date.now();
    // prefer の部品まで動かしたあと、少しの間は、あとから読み込まれた中身で部品が画面の外へずれたら動かし直す
    // （使う人が自分で画面を動かしたら、それ以上は動かさない）
    let preferScrolledAt = 0;
    let userMoved = false;
    const onUserMove = () => {
      userMoved = true;
    };
    window.addEventListener("wheel", onUserMove, { passive: true });
    window.addEventListener("touchstart", onUserMove, { passive: true });
    window.addEventListener("keydown", onUserMove);
    // 指す先の大きさが変わったら測り直す
    let observed: HTMLElement | null = null;
    const ro = new ResizeObserver(() => schedule());
    // prefer の部品を待つ間は、target を指さずに待つ。待ち終わったらもう一度測る
    const preferTimer = step.prefer ? setTimeout(() => schedule(), PREFER_WAIT_MS + 50) : null;
    // いま指している部品の種類（alt・prefer・target）。変わったら、そこまで画面を動かして場所が落ち着くのを待ち直す
    let lastKind = "";
    const findTarget = (): { el: HTMLElement | null; preferred: boolean; waiting: boolean; alt: boolean } => {
      if (step.alt) {
        const alt = findVisible(step.alt.selector);
        if (alt && alt.getClientRects().length > 0) return { el: alt, preferred: true, waiting: false, alt: true };
      }
      if (step.prefer) {
        const preferred = findVisible(step.prefer);
        if (preferred && preferred.getClientRects().length > 0) {
          return { el: preferred, preferred: true, waiting: false, alt: false };
        }
        if (Date.now() - startedAt < PREFER_WAIT_MS) return { el: null, preferred: false, waiting: true, alt: false };
      }
      return { el: findVisible(tourSelector(step.target)), preferred: false, waiting: false, alt: false };
    };
    // byTimer：出ている間の測り直し（REMEASURE_MS ごと）。場所を合わせるだけで、動かし直しはしない
    const measure = (byTimer = false) => {
      frame = 0;
      const text = elsewhereText(step, pathname, (sel) => document.querySelector(sel) !== null);
      setElsewhere((prev) => (prev === text ? prev : text));
      setViewport((v) =>
        v.width === window.innerWidth && v.height === window.innerHeight
          ? v
          : { width: window.innerWidth, height: window.innerHeight },
      );
      const area = keyboardVisibleArea(window.innerHeight, window.visualViewport);
      setVisible((prev) => (prev?.top === area?.top && prev?.bottom === area?.bottom ? prev : area));
      setDockX(dockCenterX(findVisible(tourSelector("main-items"))?.getBoundingClientRect() ?? null, window.innerWidth));
      if (
        step.advance.kind === "present" &&
        !advanced.current &&
        shownStep === index &&
        document.querySelector(step.advance.selector)
      ) {
        advanced.current = true;
        onNextRef.current();
        return;
      }
      // 読み込みの骨組みが見えている間は、指す先の場所がまだ決まらないので待つ（出すとずれて見える）
      if (!shownOnce && loadingVisible()) {
        if (missingTimer) {
          clearTimeout(missingTimer);
          missingTimer = null;
        }
        targetRef.current = null;
        setRect((prev) => (prev === null ? prev : null));
        return;
      }
      const { el, preferred, waiting, alt } = findTarget();
      const kind = !el ? "" : alt ? "alt" : preferred ? "prefer" : "target";
      if (kind && kind !== lastKind) {
        if (lastKind) {
          scrolled.current = false;
          shownOnce = false;
          preferScrolledAt = 0;
          userMoved = false;
        }
        lastKind = kind;
        setUsingAlt(alt);
      }
      const r = el?.getBoundingClientRect();
      // 初めて出す前から押せない（disabled）押す所は、無いのと同じに扱い、どこで続くかの一言を出す
      // （確かめ待ちの反映のお願いがある話し合いの「決まったことの下書きを作る」など。押したあとの「作っています…」は出したあとなので続ける）
      const disabledBeforeShown = !shownOnce && el instanceof HTMLButtonElement && el.disabled;
      if (!el || !r || (r.width === 0 && r.height === 0) || disabledBeforeShown) {
        targetRef.current = null;
        setRect((prev) => (prev === null ? prev : null));
        if (!waiting && !missingTimer) missingTimer = setTimeout(() => setMissingLong(true), 900);
        return;
      }
      if (missingTimer) {
        clearTimeout(missingTimer);
        missingTimer = null;
      }
      setMissingLong(false);
      if (observed !== el) {
        if (observed) ro.unobserve(observed);
        ro.observe(el);
        observed = el;
      }
      // 見えていなければ、1 回だけそこまで画面を動かしてから出す（prefer の歩みで target を指すときは動かさない）
      const outOfView = r.top < 0 || r.bottom > window.innerHeight;
      if (
        !byTimer &&
        preferred &&
        scrolled.current &&
        !userMoved &&
        preferScrolledAt > 0 &&
        Date.now() - preferScrolledAt > 800 &&
        Date.now() - preferScrolledAt < 4000 &&
        outOfView
      ) {
        preferScrolledAt = Date.now();
        bringIntoView(el, false, step.dockNarrow);
        schedule();
        return;
      }
      if (!scrolled.current && (preferred || !step.prefer || step.scrollFallback)) {
        scrolled.current = true;
        if (preferred) preferScrolledAt = Date.now();
        if (outOfView) {
          bringIntoView(el, true, step.dockNarrow);
          schedule();
          return;
        }
      }
      const next = { top: r.top, left: r.left, width: r.width, height: r.height };
      // 初めて出すときは、指す先の場所が少しの間（SETTLE_MS）動かなくなってから出す
      // （あとから読み込まれた部品で位置がずれ、枠が違う所を指して見えるのを防ぐ）
      if (!shownOnce) {
        const key = `${next.top},${next.left},${next.width},${next.height}`;
        if (key !== pendingKey) {
          pendingKey = key;
          pendingSince = Date.now();
        }
        if (Date.now() - pendingSince < SETTLE_MS) {
          if (settleTimer) clearTimeout(settleTimer);
          settleTimer = setTimeout(schedule, SETTLE_MS - (Date.now() - pendingSince) + 20);
          return;
        }
        shownOnce = true;
        setLabelRead((prev) => (prev?.text && prev.mode === wordMode ? prev : { mode: wordMode, text: labelFromText(el.innerText) }));
      }
      targetRef.current = el;
      shownStep = index;
      const noticeEl = step.keepClear ? findVisible(step.keepClear) : null;
      setNotice(noticeEl);
      setNoticeBelow(noticeEl ? Math.max(0, noticeEl.getBoundingClientRect().bottom - r.bottom) : 0);
      setRect((prev) => (sameRect(prev, next) ? prev : next));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(() => measure());
    };
    // 予約（requestAnimationFrame）が残ったままでも測れるよう、予約を取り消してすぐ測る
    remeasureRef.current = () => {
      const byTimer = frame === 0;
      if (frame) cancelAnimationFrame(frame);
      measure(byTimer);
    };
    schedule();
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    // キーボードが出たとき・拡大したとき（window の resize・scroll は起きない）
    const vv = window.visualViewport;
    vv?.addEventListener("resize", schedule);
    vv?.addEventListener("scroll", schedule);
    return () => {
      remeasureRef.current = null;
      if (frame) cancelAnimationFrame(frame);
      if (missingTimer) clearTimeout(missingTimer);
      if (settleTimer) clearTimeout(settleTimer);
      if (preferTimer) clearTimeout(preferTimer);
      window.removeEventListener("wheel", onUserMove);
      window.removeEventListener("touchstart", onUserMove);
      window.removeEventListener("keydown", onUserMove);
      ro.disconnect();
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      vv?.removeEventListener("resize", schedule);
      vv?.removeEventListener("scroll", schedule);
    };
  }, [step, pathname, index, wordMode]);

  // 押す所の下の知らせは、覆いより手前に白地で出す（覆いの下では赤い字が読みにくい）。案内が無くなれば元に戻る
  useEffect(() => {
    if (!notice) return;
    const lift = ["relative", "z-[61]", "bg-white", "ring-4", "ring-white"];
    notice.classList.add(...lift);
    return () => notice.classList.remove(...lift);
  }, [notice]);

  // 吹き出しの高さを測る（置き場所を決めるため）。指す部品の有無・たたむかで吹き出しの要素が替わるので測り直す
  const rectShown = rect !== null;
  // 押す所がまるごと画面の外か（吹き出しが画面の下の小さな 1 行になる。測る要素が替わるので測り直す）
  const offscreenNow =
    rect !== null &&
    (rect.top + rect.height + SPOT_PAD <= (visible?.top ?? 0) ||
      rect.top - SPOT_PAD >= (visible?.bottom ?? viewport.height));
  useEffect(() => {
    const el = bubbleRef.current;
    if (!el) return;
    // 画面の下の小さな 1 行（押す所が画面の外のとき）の高さは、置き場所を決める高さに使わない
    const ro = new ResizeObserver(() => {
      if (el.dataset.compact !== "true") {
        setBubbleHeight(el.offsetHeight);
        setBubbleMeasured(true);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [rectShown, missingLong, viewport.width, offscreenNow]);

  // 出たら、読み上げの人のためにフォーカスを吹き出しへ（歩みごとに 1 回。画面は動かさない）
  const shown = rect !== null || missingLong;
  useEffect(() => {
    if (!shown || focused.current) return;
    focused.current = true;
    bubbleRef.current?.focus({ preventScroll: true });
  }, [shown]);

  // 吹き出しか枠が出ている間は、ときどき測り直す（値が同じなら何も変わらない）
  useEffect(() => {
    if (!shown) return;
    const timer = setInterval(() => remeasureRef.current?.(), REMEASURE_MS);
    return () => clearInterval(timer);
  }, [shown]);

  // ほかの所を押したとき：覆いは残し、指す先（最後の歩みは「閉じる」）を軽く揺らして「ここ」を示す
  const nudge = useCallback(() => {
    setNudges((n) => n + 1);
    const el = targetRef.current;
    if (el && !isFinish) {
      const r = el.getBoundingClientRect();
      if (r.bottom <= 0 || r.top >= window.innerHeight) bringIntoView(el, true, step.dockNarrow);
    }
    if (reducedMotion()) {
      setStrong(true);
      return;
    }
    const options: KeyframeAnimationOptions = { duration: 420, easing: "ease-in-out" };
    if (isFinish) {
      closeRef.current?.animate(SHAKE, options);
      return;
    }
    targetRef.current?.animate(SHAKE, options);
    spotRef.current?.animate(SHAKE, options);
  }, [isFinish, step.dockNarrow]);
  useEffect(() => {
    if (!strong) return;
    const timer = setTimeout(() => setStrong(false), 1500);
    return () => clearTimeout(timer);
  }, [strong, nudges]);

  // 覆いが出ている間は、指す先と吹き出しのほかは押せない（押すと nudge）。
  // 覆い自体は押しても素通りにして、画面を動かす（ホイール・指でのスクロール）はそのまま使えるようにする
  useEffect(() => {
    if (!rectShown) return;
    const allowed = (target: EventTarget | null) => {
      if (!(target instanceof Node)) return true;
      if (bubbleRef.current?.contains(target)) return true;
      if (targetRef.current?.contains(target)) return true;
      // prefer を指しているときの、もう一つの押す所（同じ見本の話し合いの、一覧の側）
      if (!isFinish && target instanceof Element && target.closest(tourSelector(step.target))) return true;
      // 押す所の下の知らせの中のリンク（「下書きを開く」）
      if (step.keepClear && target instanceof Element && target.closest(step.keepClear)) return true;
      // 逃げ道は残す：デモの帯（入り直す）と、ヘッダーのボタン（使い方を見る・視点の切り替え・ログアウト）
      if (target instanceof Element && target.closest('[data-testid="demo-banner"], header button')) return true;
      // ほかの窓（確認の窓など）が開いているときは、そちらを使えるようにする
      if (document.querySelector("dialog[open]")) return true;
      return false;
    };
    const onClick = (e: MouseEvent) => {
      if (allowed(e.target)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      nudge();
    };
    const onDown = (e: MouseEvent) => {
      if (allowed(e.target)) return;
      // 入力欄にフォーカスが移ったり、文字が選ばれたりしないように
      e.preventDefault();
    };
    window.addEventListener("click", onClick, true);
    window.addEventListener("mousedown", onDown, true);
    return () => {
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("mousedown", onDown, true);
    };
  }, [rectShown, nudge, isFinish, step.target, step.keepClear]);

  // 指す部品が無いときの、画面の下に固定する一言：吹き出しの分だけ下を空けて、いちばん下の中身まで読めるようにする
  // - 画面ごと動く画面（下書きの画面など）は body の下の余白
  // - 高さを画面に合わせている画面（話し合いの画面）は --tour-dock-h の分だけ低くする（BranchScreen が読む）
  const narrow = viewport.width > 0 && viewport.width < NARROW_WIDTH;
  const bottomFixed = rect === null && missingLong;


  // 上にも下にも吹き出しが入らない歩み（makeRoom）は、入るだけ画面を 1 回動かす（歩みごとに 1 回）。
  // 狭い画面でも動かす（第9周 K1：添える一言の字を大きくした分、吹き出しが高くなり、項目に重なる余地ができるため）
  // 第8周 H6：幅 1280 の 7 歩目で、画面の真ん中の「いま載った」項目の上下に入らず、右に逃げた吹き出しが右の話し合いの列の文字を隠していた
  const roomMade = useRef(false);
  useEffect(() => {
    if (!step.makeRoom || roomMade.current || !rect || !bubbleMeasured) return;
    const root = document.scrollingElement ?? document.documentElement;
    if (root.scrollHeight <= window.innerHeight + 1) return;
    const spotBox = {
      top: rect.top - SPOT_PAD,
      left: rect.left - SPOT_PAD,
      width: rect.width + SPOT_PAD * 2,
      height: rect.height + SPOT_PAD * 2,
    };
    // 指す先が画面の外（使う人が動かした）なら動かさない（「案内の場所へ戻る」の 1 行になる）
    if (spotBox.top + spotBox.height <= 0 || spotBox.top >= window.innerHeight) return;
    const delta = scrollForRoom(spotBox, { height: bubbleHeight }, window.innerHeight, step.sides);
    if (delta === 0) return;
    roomMade.current = true;
    window.scrollBy({ top: delta, behavior: reducedMotion() ? "auto" : "smooth" });
  }, [step.makeRoom, step.sides, rect, bubbleHeight, bubbleMeasured]);
  // 「小さくする」で 1 行にたたむ（中身を読みたいとき）。歩みが変わると元に戻る（key が歩みごと）
  // 画面の下に固定する一言と、狭い画面の押す歩み（吹き出しが真下の中身を隠すため）で出す
  // たたんだときの促しの回数を覚えておき、そのあとほかの所を押したら（促しが増えたら）広げて理由の一言を見せる。
  // たたんだままだと、押しても何も起きず理由も出ないので、壊れたと思われた（12/8 のレビュー）
  const [collapsedAt, setCollapsedAt] = useState<number | null>(null);
  const setCollapsed = (on: boolean) => setCollapsedAt(on ? nudges : null);
  const foldable = bottomFixed || (rect !== null && narrow && !isFinish);
  const folded = foldable && collapsedAt === nudges;

  // 本文の下に添える一言（最後の歩みで「閉じる」のとき：エンジニアモードがあること）。エンジニアモードの人には出さない
  const note = stepNote(step, { narrow, engineer: wordMode === "engineer", finish });
  const noteGlow = note && !folded ? note.glow : null;
  // 一言が出ている間だけ、メニューの押す所を軽く光らせる（新しいボタンは足さない。閉じれば元に戻る）
  useEffect(() => {
    if (!noteGlow) return;
    const el = document.querySelector<HTMLElement>(noteGlow);
    if (!el) return;
    const glow = ["ring-2", "ring-indigo-500", "ring-offset-2", "motion-safe:animate-pulse"];
    el.classList.add(...glow);
    el.setAttribute("data-tour-glow", "true");
    return () => {
      el.classList.remove(...glow);
      el.removeAttribute("data-tour-glow");
    };
  }, [noteGlow]);
  const noteLine = note && (
    <p data-testid="tour-note" className="mt-2 text-sm text-slate-700">
      {/* 「エンジニアモード」の言葉だけ太字（読み飛ばされないように。第9周 K1） */}
      {note.text.split(/(エンジニアモード)/).map((part, i) =>
        part === "エンジニアモード" ? <strong key={i} className="font-bold">{part}</strong> : part,
      )}
    </p>
  );
  useEffect(() => {
    if (!bottomFixed) return;
    const body = document.body;
    const root = document.documentElement;
    const before = body.style.paddingBottom;
    const space = `${bubbleHeight + 24}px`;
    body.style.paddingBottom = space;
    root.style.setProperty("--tour-dock-h", space);
    return () => {
      body.style.paddingBottom = before;
      root.style.removeProperty("--tour-dock-h");
    };
  }, [bottomFixed, bubbleHeight]);

  // 切り抜きを出している間の、ページの下の余白（第7周 T5：accept4 の「5 件目を隠す」の直し）。
  // 押す所を画面の上へ動かして外に出すと、吹き出しは画面の下の小さな 1 行になる。どの中身もその 1 行より上まで
  // 動かして読めるよう、下に余白を足す。狭い画面では、押す所が画面の上の外へ出るところまで動かせる余白にする
  // （ページが短いと押す所が外へ出ず、吹き出しが押す所のすぐ下の 1・2 件目を隠したままだった）。
  // 高さを画面に合わせている画面（話し合いの画面。data-tour-fixed-layout）は中の枠が動くので足さない
  const rectShownForPad = rect !== null;
  useEffect(() => {
    if (!rectShownForPad) return;
    if (document.querySelector("[data-tour-fixed-layout]")) return;
    const body = document.body;
    const before = body.style.paddingBottom;
    let space = COMPACT_SPACE;
    const el = targetRef.current;
    if (narrow && el) {
      const r = el.getBoundingClientRect();
      const targetBottom = r.bottom + SPOT_PAD + window.scrollY;
      const padNow = parseFloat(getComputedStyle(body).paddingBottom) || 0;
      const docHeight = document.documentElement.scrollHeight - padNow;
      space = Math.max(space, Math.ceil(targetBottom + window.innerHeight - docHeight) + 8);
    }
    body.style.paddingBottom = `${space}px`;
    return () => {
      body.style.paddingBottom = before;
    };
  }, [rectShownForPad, narrow]);

  // Esc：最後の歩みは閉じる、それまでは飛ばすと同じ
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // ほかの窓（確認の窓など）が開いているときは、そちらを閉じるだけにする
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog[open]")) return;
      if (isFinish) onCloseRef.current();
      else onSkipRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isFinish]);

  const total = stepsOf(flow).length;
  const titleId = `tour-title-${index}`;
  const bodyId = `tour-body-${index}`;
  const roles = (text: string) => t(fillRoles(text, context.names));
  const title = roles(step.title);
  // 1 歩目は 2 画面（「新しい話し合い」を押す → 題名を入れて始める）。2 画面目は「1 / 7（続き）」と出す（第8周 F12）
  const counter = stepCounter(index, total, usingAlt);
  const announce = (
    <p className="sr-only" aria-live="polite">
      {`${counter}：${title}`}
    </p>
  );

  const returnLabel = fillRoles(RETURN_MEMBER_LABEL, context.names);
  async function chooseReturn() {
    if (returning) return;
    setReturning(true);
    setReturnError(false);
    if (await onReturnMember()) return;
    setReturning(false);
    setReturnError(true);
  }

  const closeButton =
    finish === "return-member" ? (
      // 反映する側の視点の最後の歩み：「閉じる」は控えめに、主ボタンは文と同じ「{member}に戻る」
      <span className="flex items-center gap-2">
        <button
          type="button"
          onClick={onClose}
          className="rounded-md px-2 py-1 text-sm text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        >
          {closeLabel(flow, index)}
        </button>
        <button
          ref={closeRef}
          type="button"
          data-testid="tour-return-member"
          disabled={returning}
          onClick={() => void chooseReturn()}
          className="rounded-md bg-indigo-600 px-3 py-1 text-sm text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          {returning ? "切り替えています…" : returnLabel}
        </button>
      </span>
    ) : (
      <button
        ref={closeRef}
        type="button"
        onClick={isFinish ? onClose : onSkip}
        className={
          isFinish
            ? "rounded-md bg-indigo-600 px-3 py-1 text-sm text-white hover:bg-indigo-700"
            : "rounded-md px-2 py-1 text-sm text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        }
      >
        {closeLabel(flow, index)}
      </button>
    );

  const buttons = (
    <div className="mt-3 flex items-center justify-between gap-2">
      {closeButton}
      {foldable && (
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          className="rounded-md px-2 py-1 text-sm text-indigo-600 hover:bg-slate-100 hover:text-indigo-700"
        >
          小さくする
        </button>
      )}
    </div>
  );

  // 「小さくする」でたたんだ形：1 行（何の歩みかと「広げる」だけ）
  const collapsedRow = (
    <div className="flex min-w-0 items-center justify-between gap-2">
      <p className="min-w-0 truncate text-xs">
        <span className="font-medium text-indigo-600">
          {counter}
        </span>
        <span id={titleId} className="ml-1.5 font-bold text-slate-900">
          {title}
        </span>
      </p>
      <button
        type="button"
        onClick={() => setCollapsed(false)}
        className="shrink-0 rounded-md px-2 py-0.5 text-xs text-indigo-600 hover:bg-slate-100 hover:text-indigo-700"
      >
        広げる
      </button>
    </div>
  );

  const header = (
    <>
      <p className="text-xs font-medium text-indigo-600">
        {counter}
      </p>
      <h2 id={titleId} className="mt-0.5 text-sm font-bold text-slate-900">
        {title}
      </h2>
    </>
  );

  // プロジェクトの画面にいるときは、プロジェクトの画面へのリンクは出さない（同じ画面へのリンクになる）
  const link =
    step.linkTo && projectId && !(step.linkTo === "project" && isProjectTopPath(pathname))
      ? step.linkTo === "history"
        ? { href: `/projects/${encodeURIComponent(projectId)}/history`, text: t("変わった記録の画面へ") }
        : { href: `/projects/${encodeURIComponent(projectId)}`, text: "プロジェクトの画面へ" }
      : null;

  // 指す部品が無いときの文。最後の歩みで、いまの視点の本文があるとき（2 人の流れで出す側に戻った）はそちらを出す
  // （ヘッダーの視点の切り替えで戻ると読み込み直しになり、「いま載った」の札が無いと戻ったことが伝わらなかった。第8周 G1）
  const missingText =
    isFinish && context.perspective && step.bodyAs?.[context.perspective]
      ? stepBodySource(step, { narrow, perspective: context.perspective, alt: false })
      : elsewhere;

  // 指す部品が今の画面に無い：画面の下に小さく、どこで続くかを出す（覆いは出さない）
  if (!rect) {
    if (!missingLong) return announce;
    const width = Math.max(0, Math.min(340, (viewport.width || 375) - 32));
    return (
      <>
        {announce}
        <div
          ref={bubbleRef}
          role="dialog"
          aria-modal="false"
          aria-labelledby={titleId}
          aria-describedby={folded ? undefined : bodyId}
          tabIndex={-1}
          data-testid="tour-bubble"
          data-docked="true"
          data-collapsed={folded ? "true" : undefined}
          style={{ width, left: dockX ?? "50%", ...aboveKeyboardStyle(visible, folded ? 8 : 16) }}
          className={`fixed z-[61] -translate-x-1/2 rounded-lg border border-slate-200 bg-white shadow-lg outline-none ${
            folded ? "bottom-2 px-3 py-1.5" : "bottom-4 p-4"
          }`}
        >
          {folded ? (
            collapsedRow
          ) : (
            <>
              {header}
              <p id={bodyId} className="mt-1 text-sm text-slate-700">
                {roles(missingText)}
                {link && (
                  <Link href={link.href} className="ml-1 text-indigo-600 underline hover:text-indigo-700">
                    {link.text}
                  </Link>
                )}
              </p>
              {noteLine}
              {buttons}
            </>
          )}
        </div>
      </>
    );
  }

  // スポットライト：画面全体を薄いグレーで覆い、指す先だけを切り抜いて明るく見せる（縁取りと軽い光）
  const spot = {
    top: rect.top - SPOT_PAD,
    left: rect.left - SPOT_PAD,
    width: rect.width + SPOT_PAD * 2,
    height: rect.height + SPOT_PAD * 2,
  };
  const vp = { width: viewport.width || window.innerWidth, height: viewport.height || window.innerHeight };
  const ring = clipRing(spot, vp);
  const place = placeBubbleVisible(spot, { height: bubbleHeight }, vp, { narrow, sides: step.sides }, visible);
  const bodySource = stepBodySource(step, { narrow, perspective: context.perspective, alt: usingAlt });
  // 3 歩目で AI が使えず見本の下書きを入れたときは、「AI が作った」と言わない（sampleDraft.ts）
  const sampleBranch = branchIdOfMergePath(pathname);
  const asSample = sampleBranch !== null && readSampleDraftNote(sampleBranch) !== null ? sampleAwareText : (x: string) => x;
  const body = bubbleBody(
    { body: asSample(roles(bodySource)), bodyFallback: step.bodyFallback && asSample(roles(step.bodyFallback)) },
    usingAlt ? null : label,
  );

  // 押す所が画面の外（使う人が画面を動かした）：覆いを外し、画面の下に小さな 1 行で残す（中身を読めるように）
  if (place.offscreen) {
    const width = Math.max(0, Math.min(360, vp.width - 32));
    return (
      <>
        {announce}
        <div
          ref={bubbleRef}
          role="dialog"
          aria-modal="false"
          aria-labelledby={titleId}
          tabIndex={-1}
          data-testid="tour-bubble"
          data-offscreen={place.offscreen}
          data-compact="true"
          style={{ width, left: dockX ?? "50%", ...aboveKeyboardStyle(visible, 8) }}
          className="fixed bottom-2 z-[61] -translate-x-1/2 rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-lg outline-none"
        >
          <p className="min-w-0 truncate text-xs">
            <span className="font-medium text-indigo-600">
              {counter}
            </span>
            <span id={titleId} className="ml-1.5 font-bold text-slate-900">
              {title}
            </span>
          </p>
          <div className="mt-1.5 flex items-center justify-between gap-2">
            {closeButton}
            <button
              type="button"
              data-testid="tour-back"
              onClick={() => targetRef.current && bringIntoView(targetRef.current, true, step.dockNarrow)}
              className="rounded-md bg-indigo-600 px-3 py-1 text-sm text-white hover:bg-indigo-700"
            >
              案内の場所へ戻る
            </button>
          </div>
        </div>
      </>
    );
  }

  // 狭い画面で、押す所の下の中身を確かめる歩み（反映のお願いの画面の 4・6 歩目）：
  // 吹き出しを押す所のすぐ下に出すと、説明文と 1 件目を隠して「確かめて」と言っても読めない（第8周）。
  // 押す所が画面の上のほうにあれば、吹き出しは画面の下に固定して、押す所と吹き出しの間に中身を見せる
  const dockTop = (visible?.bottom ?? vp.height) - DOCK_MARGIN - bubbleHeight;
  const docked = narrow && step.dockNarrow === true && spot.top + spot.height + BUBBLE_GAP <= dockTop;
  // 押す所の下に知らせが出ていれば、その下へずらす
  const placeTop = topBelowNotice(place, noticeBelow, bubbleHeight, (visible?.bottom ?? vp.height) - DOCK_MARGIN);
  const dockWidth = Math.max(0, vp.width - DOCK_MARGIN * 2);

  return (
    <>
      {announce}
      <div
        ref={spotRef}
        aria-hidden="true"
        data-testid="tour-overlay"
        data-nudges={nudges}
        style={{
          top: ring.top,
          left: ring.left,
          width: ring.width,
          height: ring.height,
          // 内側は縁取りと軽い光、外側（9999px）は画面の残りを薄いグレーで覆う。
          // 画面の端にかかる部品（スマホの入力欄など）は、縁取りが画面の外に出て見えないので、内側に描く（第9周）
          boxShadow: `${ring.clipped ? insetRing(strong) : strong ? RING_STRONG : RING}, 0 0 0 9999px ${DIM}`,
        }}
        className="pointer-events-none fixed z-[60] rounded-lg transition-[box-shadow] duration-200 motion-reduce:transition-none"
      />
      <div
        ref={bubbleRef}
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        aria-describedby={folded ? undefined : bodyId}
        tabIndex={-1}
        data-testid="tour-bubble"
        data-side={docked ? undefined : place.side}
        data-docked={docked ? "bottom" : undefined}
        data-collapsed={folded ? "true" : undefined}
        style={
          docked
            ? { bottom: DOCK_MARGIN, left: DOCK_MARGIN, width: dockWidth, ...aboveKeyboardStyle(visible, DOCK_MARGIN) }
            : { top: placeTop, left: place.left, width: place.width }
        }
        className={`fixed z-[61] rounded-lg border border-slate-200 bg-white shadow-lg outline-none ${
          folded ? "px-3 py-1.5" : "p-4"
        }`}
      >
        {!docked && <Arrow side={place.side} offset={place.arrow} />}
        {folded ? (
          collapsedRow
        ) : (
          <>
            {header}
            <p id={bodyId} className="mt-1 text-sm text-slate-700">
              {body}
            </p>
            {noteLine}
            {nudges > 0 && (
              <p role="status" data-testid="tour-nudge-hint" className="mt-2 text-xs text-indigo-700">
                {finish === "return-member"
                  ? `「${returnLabel}」を押してください（ここで終えるときは「閉じる」）。`
                  : isFinish
                    ? "終えるときは「閉じる」を押してください。"
                    : "まず明るくなっている所を押してください（やめるときは「飛ばす」）。"}
              </p>
            )}
            {returnError && (
              <p role="alert" className="mt-2 text-xs text-red-700">
                {`切り替えられませんでした。画面の上の「${context.names.member}」から切り替えてください。`}
              </p>
            )}
            {buttons}
          </>
        )}
      </div>
    </>
  );
}
