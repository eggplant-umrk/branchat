// 初めての人向けの使い方の案内（ツアー）の、歩みの中身と進み方の決まり。
// 画面に依らない純粋な部分だけをここに置く（単体テストで確かめる：tests/unit/tour.test.ts）。
//
// 第7周 T5：案内を本筋の 1 周にした（持ち主が触って、見本を開いて 1 回で反映するだけでは本筋が分からなかったため）。
// 本筋：新しい話し合いを始める → 話す → AI が反映のお願いの下書きを作る → 出す → 別の人が確かめて反映する
//       → 決まったことの一覧に載る
// 流れは 2 つ（どちらも歩みの数は 7 まで）
// - pair（営業・PTA のデモ。視点の切り替えがあるとき）：出す側（営業・役員）で始め、反映のお願いを出したら
//   反映する側（PM・会長）に切り替えて反映し、決まったことの一覧に載った項目を見て、出す側に戻る（7 歩）
// - solo（個人開発者のデモ・ふつうのアカウント）：自分で出して自分で反映する短い流れ（5 歩）
// 進み方：歩みはどれも実際の操作が終わったときの合図（TourEvent）で進む。最後の歩みは見せるだけで「閉じる」で終わる
// （2 人の流れの最後で反映する側の視点のときは、吹き出しのボタンが「{member}に戻る」。押すと出す側に切り替わる）
// 第8周 G1：前は最後の歩みが変わった記録の画面で、一覧に載った姿を見ないまま終わっていた。
//   また文は「右上の営業を押して」なのにボタンは「閉じる」で、営業を押しても記録の画面のままだった。
//   いまは反映したらプロジェクトの画面へ戻り、一覧の「いま載った」項目を切り抜いて見せる
// 見せ方：歩みのあいだは画面全体を薄いグレーで覆い、指す先だけを切り抜く。吹き出しは指す先のすぐ横に矢印付きで出す
// 文の中の {member}・{owner} は場面の役割の名前（営業・PM／役員・会長）、{label} は指す先の画面の文字に置き換える

/** ブラウザに覚えるときのキー（branchchat: で始める） */
export const TOUR_STORAGE_KEY = "branchchat:tour";

/** 実際の操作が終わったことを知らせる合図 */
export type TourEvent =
  | "branch-created"
  | "message-sent"
  | "draft-created"
  | "request-opened"
  | "switched-owner"
  | "switched-member"
  | "request-merged";

export type TourAdvance =
  | { kind: "present"; selector: string }
  | { kind: "event"; event: TourEvent }
  | { kind: "finish" };

export type BubbleSide = "bottom" | "top" | "right" | "left";

/** 案内の流れ：pair は視点の切り替えのある 2 人の流れ、solo は 1 人の流れ */
export type TourFlow = "pair" | "solo";

export type TourPerspective = "owner" | "member";

export type TourStep = {
  /** 歩みの名前（見本の文を入れる歩みを見分ける・テストで使う） */
  id: "start" | "talk" | "draft" | "open" | "switch" | "merge" | "placed";
  /** 吹き出しで指す部品（data-tour の値） */
  target: string;
  title: string;
  /** 吹き出しの本文。{label} は指す先の画面の文字（押す物の名前）に置き換える */
  body: string;
  /** {label} が読めなかったときの本文 */
  bodyFallback?: string;
  /** 狭い画面（幅 640 未満）での本文（押す物の見た目が違うとき） */
  bodyNarrow?: string;
  /** いまの視点で本文を変えるとき（narrow は狭い画面） */
  bodyAs?: Partial<Record<TourPerspective, { body: string; bodyNarrow?: string }>>;
  /**
   * 先に探す、もう一つの指す先（例：「新しい話し合い」を押したあとに開く題名の欄）。
   * 画面にあればそちらを指し、本文もこちらにする
   */
  alt?: { selector: string; body: string };
  advance: TourAdvance;
  /** 指す部品が今の画面に無いときに出す一言 */
  elsewhere: string;
  /** 今の画面（パス）によって一言を変えるとき。先に合ったものを使い、どれにも合わなければ elsewhere */
  elsewhereOn?: { path: RegExp; text: string; ifPresent?: string }[];
  /** 指す部品が無いとき、どの画面へのリンクを出すか */
  linkTo?: "project" | "history";
  /**
   * 吹き出しを置く向きの順（入る所を前から探す）。省略は下・上・右・左。
   * 狭い画面（幅 640 未満）では、この中の上・下だけを使う（指す先の真上か真下）
   */
  sides?: BubbleSide[];
  /**
   * 先に探す部品（CSS のセレクタ）。見つかればこちらを指して、そこまで画面を動かす。
   * 少し待っても無ければ target を指す（画面を動かさない）
   */
  prefer?: string;
  /** prefer が無くて target を指すときも、target が画面の外ならそこまで画面を動かす */
  scrollFallback?: boolean;
  /**
   * 狭い画面（幅 640 未満）で、押す所が画面の上のほうにあるときは、吹き出しを画面の下に固定する
   * （押す所の下の説明文と項目を確かめる歩み。すぐ下に出すと確かめる中身を隠すため。第8周）
   */
  dockNarrow?: boolean;
  /**
   * 指す先の上にも下にも吹き出しが入らないときは、入るだけ画面を 1 回動かす（scrollForRoom）。
   * 横（右・左）に逃がすと隣の列の文字を隠す歩みで、sides を上・下だけにして使う（第8周 H6）
   */
  makeRoom?: boolean;
  /**
   * 押す所の下に出る知らせ（CSS のセレクタ。AI の失敗など）。出ている間は、吹き出しをその下へずらして隠さず、
   * 覆いより手前に出して読めるようにする（失敗が吹き出しの裏に隠れ、押しても何も起きないように見えた。第9周 Q1）
   */
  keepClear?: string;
  /**
   * 本文の下に小さく添える一言（「閉じる」で終える場面だけ。第8周：エンジニアモードがあることを伝える）。
   * narrow は狭い画面の言い方。glow は一言が出ている間に軽く光らせる部品（CSS のセレクタ）
   */
  note?: { body: string; bodyNarrow?: string; glow?: string };
};

/** 狭い画面の境目（Tailwind の sm と同じ） */
export const NARROW_WIDTH = 640;

/** prefer の部品を待つ時間（ms）。過ぎたら target を指す */
export const PREFER_WAIT_MS = 1200;

export const tourSelector = (target: string) => `[data-tour="${target}"]`;

const MERGE_PATH = /^\/projects\/[^/]+\/branches\/[^/]+\/merge\/?$/;
const BRANCH_PATH = /^\/projects\/[^/]+\/branches\/[^/]+\/?$/;
const PROJECT_PATH = /^\/projects\/[^/]+\/?$/;

const INTRO = "branchat は、話し合いから AI が「決まったこと」の下書きを作り、確かめて残していくチャットです。";

// ---- 歩みの部品（2 つの流れで使い回す） ----

const START_COMMON = {
  id: "start",
  target: "new-branch",
  title: "話し合いを始める",
  // 「新しい話し合い」を押すと題名の欄が開く。そこからは欄を指す（見本の題名を入れておく）
  alt: {
    selector: tourSelector("branch-form"),
    body: "見本の題名を入れておきました。このまま（書き換えてもかまいません）「話し合いを始める」を押します。",
  },
  advance: { kind: "event", event: "branch-created" },
  elsewhere: "プロジェクトの画面の「新しい話し合い」から始めます。",
  linkTo: "project",
  // 画面のいちばん上の 1 行の案内の「新しい話し合い」を先に指す（スマホでページの下まで動かさずに済む）。
  // 1 行の案内が出ていない（デモでない人）ときは、話し合いの一覧の「新しい話し合い」
  prefer: tourSelector("new-branch-top"),
  scrollFallback: true,
} satisfies Partial<TourStep>;

const TALK: TourStep = {
  id: "talk",
  target: "composer",
  title: "話す",
  body: "話し合いが始まりました。入力欄に見本の発言を入れておきました。「送信」を押して書き込みます（書き換えてもかまいません）。",
  advance: { kind: "event", event: "message-sent" },
  elsewhere: "始めた話し合いの画面の、いちばん下の入力欄から書き込みます。",
  elsewhereOn: [{ path: PROJECT_PATH, text: "話し合いの一覧から、始めた話し合いを開くと続きます。" }],
  // 入力欄は画面の下にあるので、吹き出しはその上（まだ発言の無い所）
  sides: ["top", "bottom", "right", "left"],
};

const DRAFT: TourStep = {
  id: "draft",
  target: "draft-button",
  title: "AI に下書きを作らせる",
  body: "話がまとまったら、「{label}」を押します。AI が話し合いを読んで、反映のお願いの下書きを作ります（10〜20 秒ほどかかることがあります）。",
  bodyFallback: "話がまとまったら、このボタンを押します。AI が話し合いを読んで、反映のお願いの下書きを作ります（10〜20 秒ほどかかることがあります）。",
  advance: { kind: "event", event: "draft-created" },
  keepClear: tourSelector("draft-notice"),
  elsewhere: "話し合いの画面の「決まったことの下書きを作る」を押してください。",
  elsewhereOn: [
    {
      // 確かめ待ちの反映のお願いがすでにある（下書きは作れない）
      path: BRANCH_PATH,
      ifPresent: '[data-open-request="true"]',
      text: "この話し合いには、確かめ待ちの反映のお願いがあります。上の「反映のお願いを開く」から、反映のお願いの画面へ進んでください。",
    },
    { path: MERGE_PATH, text: "話し合いの画面に戻って「決まったことの下書きを作る」を押すと、ここに下書きが入ります。" },
  ],
};

const PLACED_COMMON = {
  id: "placed",
  // 反映した直後のプロジェクトの画面で、決まったことの一覧の「いま載った」項目（MainPanel が付ける）
  target: "just-placed",
  title: "決まったことの一覧に載りました",
  advance: { kind: "finish" },
  elsewhere: "プロジェクトの画面の「決まったこと」の一覧に、いま反映した項目が載っています。",
  elsewhereOn: [
    {
      // 一覧の「いま載った」の札が読めなかった（読み込み直したなど）
      path: PROJECT_PATH,
      text: "いま反映した項目は、「決まったこと」の一覧に載っています。誰が出して誰が反映したかは、一覧の上の「変わった記録」で見られます。",
    },
  ],
  linkTo: "project",
  // 項目の下（下の項目を隠しにくい）。入らなければ上。
  // 右・左には置かない（第8周 H6：幅 1280 で項目が画面の真ん中にあると上下に入らず、右に逃げて右の話し合いの列の文字を隠していた）。
  // 上にも下にも入らないときは、入るだけ画面を動かす（makeRoom）。どちらも項目の真上・真下なので、決まったことの列の内側に出る
  sides: ["bottom", "top"],
  makeRoom: true,
  // 第8周：エンジニアモードがあることを、歩みを増やさずに最後の一言で伝える（右上のメニューを軽く光らせる）
  note: {
    body: "エンジニアの方は、右上の名前のメニューから「エンジニアモード」にすると、PR・マージ・main の言葉で使えます。",
    bodyNarrow: "エンジニアの方は、右上の人の印のメニューから「エンジニアモード」にすると、PR・マージ・main の言葉で使えます。",
    glow: 'button[aria-label="アカウントのメニュー"]',
  },
} satisfies Partial<TourStep>;

/** 2 人の流れ（営業・PTA のデモ）：出す側で始め、反映する側に切り替えて反映し、出す側に戻る */
export const PAIR_STEPS: TourStep[] = [
  {
    ...START_COMMON,
    body: `${INTRO}まず{member}として、新しい議題の話し合いを始めます。「{label}」を押します。`,
    bodyFallback: `${INTRO}まず{member}として、新しい議題の話し合いを始めます。明るくなっているボタンを押します。`,
  },
  TALK,
  DRAFT,
  {
    id: "open",
    target: "open-request",
    // 第8周 F12：押すボタン「確かめてもらう」と題の言い方がずれていたので、ボタンの名前を題の頭に入れる
    // （エンジニアモードでは「レビューに出す（PR を出す）」）
    title: "確かめてもらう（反映のお願いを出す）",
    body: "AI が作った下書きです。下の項目を確かめて、よければ「{label}」を押します。{member}は反映できないので、{owner}に確かめてもらいます。",
    bodyFallback: "AI が作った下書きです。下の項目を確かめて、よければ明るくなっているボタンを押して、{owner}に確かめてもらいます。",
    advance: { kind: "event", event: "request-opened" },
    elsewhere: "反映のお願いの画面で続きます。話し合いの画面の「決まったことの下書きを作る」を押すと、下書きができてその画面が開きます。",
    elsewhereOn: [
      {
        path: MERGE_PATH,
        ifPresent: '[data-request-status="open"]',
        text: "この反映のお願いは、もう確かめ待ちです。画面の上の視点の切り替えで「{owner}」にすると、確かめて反映できます。",
      },
      {
        path: MERGE_PATH,
        ifPresent: '[data-request-status="draft"]',
        text: "出すのは{member}です。画面の上の視点の切り替えで「{member}」にしてから「確かめてもらう」を押します。",
      },
      { path: MERGE_PATH, text: "この画面には、いま出せる下書きがありません。話し合いの画面で「決まったことの下書きを作る」を押すと、ここに下書きが入ります。" },
      {
        path: BRANCH_PATH,
        ifPresent: '[data-draft-ready="true"]',
        text: "この話し合いには、まだ出していない下書きがあります。上の「下書きを開く」から下書きの画面へ進むと続きます。",
      },
    ],
    // 広い画面では右の空いている所（下に出すと 1 件目を、左に出すと題と説明を隠す）
    sides: ["right", "bottom", "top", "left"],
    dockNarrow: true,
  },
  {
    id: "switch",
    target: "perspective-switch",
    title: "{owner}に切り替える",
    body: "ここで{owner}に切り替えましょう。右上の「{owner}」を押すと、確かめて反映する側の{owner}のアカウントになります（画面が読み込み直されます）。",
    bodyNarrow:
      "ここで{owner}に切り替えましょう。上の「{owner}」を押すと、確かめて反映する側の{owner}のアカウントになります（画面が読み込み直されます）。",
    advance: { kind: "event", event: "switched-owner" },
    elsewhere: "画面の上の視点の切り替えが見つかりません。デモの帯の「入り直す」から入り直すと出ます。",
  },
  {
    id: "merge",
    target: "merge-request",
    title: "{owner}として確かめて反映する",
    body: "{member}が出した反映のお願いです。項目を確かめて、よければ「{label}」を押します。確かめの窓が出たら「OK」を押します。",
    bodyFallback: "{member}が出した反映のお願いです。項目を確かめて、よければ明るくなっているボタンを押します。確かめの窓が出たら「OK」を押します。",
    advance: { kind: "event", event: "request-merged" },
    elsewhere: "反映のお願いの画面で続きます。プロジェクトの画面の「反映のお願い」から、出した反映のお願いを開いてください。",
    elsewhereOn: [
      {
        path: MERGE_PATH,
        ifPresent: '[data-request-status="open"]',
        text: "反映するのは{owner}です。画面の上の視点の切り替えで「{owner}」にすると、確かめて反映できます。",
      },
    ],
    sides: ["right", "bottom", "top", "left"],
    dockNarrow: true,
  },
  {
    ...PLACED_COMMON,
    // 第8周 F8：最後は「{member}が出して{owner}が反映した」2 人の物語の締めにする
    // 第8周 G1：反映する側のときのボタンは「{member}に戻る」（文と同じ言葉。押すと出す側に切り替わり、同じ画面で続く）
    body: "いま反映した項目が、決まったことの一覧に「いま載った」の札付きで載りました。最後に下の「{member}に戻る」を押して、{member}の画面でも載っているのを見てみましょう。",
    bodyAs: {
      member: {
        body: "{member}に戻りました。{member}の一覧にも同じ項目が載っています。これで 2 人で 1 周です：話し合いを分けて話す → {member}が反映のお願いを出す → {owner}が確かめて反映 → 決まったことの一覧に載る。「閉じる」で終わります。",
      },
    },
  },
];

/** 1 人の流れ（個人開発者のデモ・ふつうのアカウント）：自分で出して自分で反映する */
export const SOLO_STEPS: TourStep[] = [
  {
    ...START_COMMON,
    body: `${INTRO}まず、新しい議題の話し合いを始めます。「{label}」を押します。`,
    bodyFallback: `${INTRO}まず、新しい議題の話し合いを始めます。明るくなっているボタンを押します。`,
  },
  TALK,
  DRAFT,
  {
    id: "merge",
    target: "merge-request",
    title: "中身を確かめて反映する",
    body: "AI が作った下の項目を確かめて、よければ「{label}」を押します。確かめの窓が出たら「OK」を押します（ここではあなたが管理する人なので、1 回で反映できます）。",
    bodyFallback: "AI が作った下の項目を確かめて、よければ明るくなっているボタンを押します。確かめの窓が出たら「OK」を押します。",
    advance: { kind: "event", event: "request-merged" },
    elsewhere: "反映のお願いの画面で続きます。話し合いの画面の「決まったことの下書きを作る」を押すと、下書きができてその画面が開きます。",
    elsewhereOn: [
      {
        path: MERGE_PATH,
        ifPresent: '[data-request-status="draft"]',
        text: "反映できるのは管理する人です。「確かめてもらう」を押すと、管理する人が確かめて反映できます。",
      },
      { path: MERGE_PATH, text: "この画面には、いま反映できる下書きがありません。話し合いの画面で「決まったことの下書きを作る」を押すと、ここに下書きが入ります。" },
      {
        path: BRANCH_PATH,
        ifPresent: '[data-open-request="true"]',
        text: "この話し合いには、確かめ待ちの反映のお願いがあります。上の「反映のお願いを開く」から、反映のお願いの画面へ進むと続きます。",
      },
      {
        path: BRANCH_PATH,
        ifPresent: '[data-draft-ready="true"]',
        text: "この話し合いには、まだ反映していない下書きがあります。上の「下書きを開く」から下書きの画面へ進むと続きます。",
      },
    ],
    sides: ["right", "bottom", "top", "left"],
    dockNarrow: true,
  },
  {
    ...PLACED_COMMON,
    body: "いま反映した項目が、決まったことの一覧に「いま載った」の札付きで載りました。いつ・誰が・どの話し合いから決めたかは、一覧の上の「変わった記録」で見られます。これで 1 周です。「閉じる」で終わります。",
  },
];

export const TOUR_FLOWS: Record<TourFlow, TourStep[]> = { pair: PAIR_STEPS, solo: SOLO_STEPS };

export function stepsOf(flow: TourFlow): TourStep[] {
  return TOUR_FLOWS[flow];
}

/** 案内の流れを決める：デモで、視点の切り替えができる（2 人目がいる）ときだけ 2 人の流れ */
export function chooseFlow(isDemo: boolean, canSwitchPerspective: boolean): TourFlow {
  return isDemo && canSwitchPerspective ? "pair" : "solo";
}

/** 役割の名前（{member}・{owner}）。場面に名前が無いときは「出す人」「管理する人」 */
export type RoleNames = { member: string; owner: string };
export const DEFAULT_ROLE_NAMES: RoleNames = { member: "出す人", owner: "管理する人" };

/**
 * 文の中の {member}・{owner} を役割の名前に置き換える。
 * 英字で始まる・終わる名前（PM）の前後が日本語の文字なら、半角の空白を 1 つ入れる（「PM に切り替える」）
 */
export function fillRoles(text: string, names: RoleNames): string {
  const ja = /[぀-ヿ一-鿿]/;
  const ascii = /[A-Za-z0-9]/;
  return text.replace(/\{(member|owner)\}/g, (_m, key: "member" | "owner", offset: number, whole: string) => {
    let name = names[key];
    const before = whole[offset - 1] ?? "";
    const after = whole[offset + key.length + 2] ?? "";
    if (ascii.test(name[0] ?? "") && ja.test(before)) name = ` ${name}`;
    if (ascii.test(name.slice(-1)) && ja.test(after)) name = `${name} `;
    return name;
  });
}

/** 吹き出しの本文の元（{label} を置き換える前）：視点・狭い画面・もう一つの指す先で選ぶ */
export function stepBodySource(
  step: TourStep,
  ctx: { narrow: boolean; perspective: TourPerspective | null; alt: boolean },
): string {
  if (ctx.alt && step.alt) return step.alt.body;
  const as = ctx.perspective ? step.bodyAs?.[ctx.perspective] : undefined;
  if (as) return (ctx.narrow && as.bodyNarrow) || as.body;
  return (ctx.narrow && step.bodyNarrow) || step.body;
}

export type TourState =
  | { status: "active"; step: number; flow: TourFlow }
  | { status: "done" }
  | { status: "skipped" };

/** 覚えていた文字列を読む。読めないもの・範囲外の歩みは「覚えていない」（null）とみなす。流れが無ければ 1 人の流れ */
export function parseTourState(raw: string | null): TourState | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as unknown;
    if (typeof value !== "object" || value === null) return null;
    const v = value as { status?: unknown; step?: unknown; flow?: unknown };
    if (v.status === "done" || v.status === "skipped") return { status: v.status };
    const flow: TourFlow = v.flow === "pair" ? "pair" : "solo";
    if (
      v.status === "active" &&
      typeof v.step === "number" &&
      Number.isInteger(v.step) &&
      v.step >= 0 &&
      v.step < stepsOf(flow).length
    ) {
      return { status: "active", step: v.step, flow };
    }
    return null;
  } catch {
    return null;
  }
}

/** プロジェクトの画面（/projects/[id]）か */
export function projectIdFromPath(pathname: string | null): string | null {
  const m = /^\/projects\/([^/]+)/.exec(pathname ?? "");
  return m ? decodeURIComponent(m[1]) : null;
}

export function isProjectTopPath(pathname: string | null): boolean {
  return PROJECT_PATH.test(pathname ?? "");
}

/** 自動で始めるか：デモの人が、まだ一度も案内を見ていない状態でプロジェクトの画面を開いたとき */
export function shouldAutoStart(state: TourState | null, isDemo: boolean, pathname: string | null): boolean {
  return state === null && isDemo && isProjectTopPath(pathname);
}

/**
 * 指す部品が今の画面に無いときの一言（今の画面に無いボタンを指示しないよう、画面ごとに選ぶ）。
 * ifPresent の付いたものは、その部品が画面にあるときだけ使う（isPresent が無ければ使わない）
 */
export function elsewhereText(
  step: TourStep,
  pathname: string | null,
  isPresent?: (selector: string) => boolean,
): string {
  const path = pathname ?? "";
  return (
    step.elsewhereOn?.find((e) => e.path.test(path) && (!e.ifPresent || (isPresent?.(e.ifPresent) ?? false)))?.text ??
    step.elsewhere
  );
}

/** 見せるだけの最後の歩みか */
export function isFinishStep(flow: TourFlow, step: number): boolean {
  return stepsOf(flow)[step]?.advance.kind === "finish";
}

/** 閉じるボタンの文言：最後の歩み（見せるだけ）は「閉じる」、それまでは「飛ばす」 */
export function closeLabel(flow: TourFlow, step: number): string {
  return isFinishStep(flow, step) ? "閉じる" : "飛ばす";
}

/**
 * 最後の歩みの主ボタン（第8周 G1）。
 * 2 人の流れで、まだ反映する側（PM・会長）の視点なら「{member}に戻る」（押すと出す側に切り替わる）。
 * それ以外は「閉じる」。最後の歩みでなければ null
 */
/**
 * 本文の下に添える一言（無ければ null）。
 * 出すのは「閉じる」で終える場面だけ（反映する側から「{member}に戻る」を押す前には出さない）。
 * エンジニアモードで見ている人には出さない（もう切り替えているため）
 */
export function stepNote(
  step: Pick<TourStep, "note">,
  ctx: { narrow: boolean; engineer: boolean; finish: "return-member" | "close" | null },
): { text: string; glow: string | null } | null {
  if (!step.note || ctx.engineer || ctx.finish !== "close") return null;
  return { text: (ctx.narrow && step.note.bodyNarrow) || step.note.body, glow: step.note.glow ?? null };
}

export function finishAction(
  flow: TourFlow,
  step: number,
  perspective: TourPerspective | null,
): "return-member" | "close" | null {
  if (!isFinishStep(flow, step)) return null;
  return flow === "pair" && perspective === "owner" ? "return-member" : "close";
}

/** 「{member}に戻る」のボタンの文言（{member} は fillRoles で役割の名前に置き換える） */
export const RETURN_MEMBER_LABEL = "{member}に戻る";

/**
 * 元の視点（出す側）に戻ったあとで案内を終えたことにするか（第8周）。
 * 2 人の流れの最後の歩みで、出す側に戻っていて、プロジェクトの画面の外にいるとき。
 * 戻った直後のプロジェクトの画面では「戻りました」と「閉じる」を見せるが、閉じずにほかの画面へ移ったら、
 * もう一度プロジェクトの画面へ誘わずに終える
 */
export function endsAfterReturn(
  state: TourState | null,
  perspective: TourPerspective | null,
  pathname: string | null,
): boolean {
  if (state?.status !== "active" || state.flow !== "pair") return false;
  if (!isFinishStep(state.flow, state.step)) return false;
  return perspective === "member" && !PROJECT_PATH.test(pathname ?? "");
}

/**
 * 案内を最後まで終えた人に、プロジェクトの画面の 1 行の案内で出す「次は：…」の文（第9周 K1）。
 * 終えていない人・飛ばした人は null（今までどおり「まずはこれを試してください」）。
 * perspective は、視点の切り替えができる人のいまの視点（切り替えの無い開発者の場面などは null）
 */
export function nextHint(state: TourState | null, perspective: TourPerspective | null, names: RoleNames): string | null {
  if (state?.status !== "done") return null;
  if (!perspective) return "話し合いを増やして、決まったことを 1 つずつ足していきましょう。";
  const [self, other] = perspective === "member" ? ["{member}", "{owner}"] : ["{owner}", "{member}"];
  return fillRoles(
    `「あなたの番」を見てみましょう。もう一方の視点（${other}）に切り替えて話し合いで発言し、${self}に戻ると、話し合いの一覧に「新しい発言」の印が出ます。`,
    names,
  );
}

/** 次の歩みへ（最後なら終わり） */
export function nextTourState(state: TourState): TourState {
  if (state.status !== "active") return state;
  return state.step + 1 < stepsOf(state.flow).length ? { ...state, step: state.step + 1 } : { status: "done" };
}

/** 操作の合図を受けたとき。今の歩みが待っている合図なら次へ、それ以外は変えない */
export function applyTourEvent(state: TourState | null, event: TourEvent): TourState | null {
  if (!state || state.status !== "active") return state;
  const advance = stepsOf(state.flow)[state.step].advance;
  if (advance.kind === "event" && advance.event === event) return nextTourState(state);
  return state;
}

/**
 * 反映したあとに移る画面：いつもプロジェクトの画面（決まったことの一覧で、いま載った項目を光らせる）。
 * 第8周 G1：前は案内の最後の歩みのときだけ変わった記録の画面へ移っていた。案内の最後の歩みも一覧で見せる
 */
export function afterMergeDestination(projectId: string): string {
  return `/projects/${projectId}`;
}

/** 案内の最後の歩み（一覧の「いま載った」を見せる歩み）にいるか。この間は「いま載った」の札を消さずに残す */
export function isShowingPlaced(state: TourState | null): boolean {
  return state?.status === "active" && stepsOf(state.flow)[state.step]?.id === "placed";
}

/** 案内の 3 歩目（AI に下書きを作らせる）にいるか。ここで AI が使えなければ、見本の下書きで先へ進める（sampleDraft.ts） */
export function isDraftStep(state: TourState | null): boolean {
  return state?.status === "active" && stepsOf(state.flow)[state.step]?.id === "draft";
}

/** 見本の文（題名と発言）を入れる歩みか */
export function sampleKindAt(state: TourState | null): "title" | "message" | null {
  if (state?.status !== "active") return null;
  const id = stepsOf(state.flow)[state.step]?.id;
  if (id === "start") return "title";
  if (id === "talk") return "message";
  return null;
}

/**
 * 指す先が画面の外のとき、画面を動かす量（px、下へ正）。押す所が画面の真ん中より少し下（68%）に来るだけ動かす
 * （受け入れ第6周：真ん中に合わせると、スマホで上の帯やヘッダーを見ないまま大きく飛んでいた）
 */
export function scrollDeltaFor(
  target: { top: number; height: number },
  viewportHeight: number,
  ratio = 0.68,
): number {
  const want = viewportHeight * ratio - target.height / 2;
  return Math.round(target.top - Math.max(want, 0));
}

/** 本文の {label} を、指す先の画面の文字に置き換える（読めなければ bodyFallback か、{label} を消した本文） */
export function bubbleBody(step: { body: string; bodyFallback?: string }, label: string | null): string {
  const name = label?.replace(/\s+/g, " ").trim();
  if (!step.body.includes("{label}")) return step.body;
  if (name) return step.body.replace("{label}", name);
  return step.bodyFallback ?? step.body.replace("「{label}」", "");
}

/**
 * 指す先の画面の文字（押す物の名前）：見えている文字の最初の 1 行。
 * 話し合いの一覧の「止まっている」の札は名前ではないので外す。長すぎるものは使わない
 */
export function labelFromText(text: string | null | undefined): string | null {
  const first = (text ?? "")
    .split(/\r?\n/)
    .map((t) => t.trim())
    .find((t) => t.length > 0);
  if (!first) return null;
  const name = first.replace(/^止まっている\s*/, "").trim();
  return name.length > 0 && name.length <= 40 ? name : null;
}

export type Box = { top: number; left: number; width: number; height: number };

export type BubblePlace = {
  top: number;
  left: number;
  width: number;
  /** 吹き出しが指す先のどちら側にあるか（矢印は反対側の縁に付く） */
  side: BubbleSide;
  /** 矢印の位置（上下に置くときは吹き出しの左端から、左右に置くときは上端からの px） */
  arrow: number;
  /**
   * 指す先がまるごと画面の外（使う人が画面を動かした）：above は画面より上、below は下。
   * このときは吹き出しを画面の端に残し（矢印なし）、「案内の場所へ戻る」を出す
   */
  offscreen: "above" | "below" | null;
};

/** 吹き出しと指す先（の枠）の間 */
export const BUBBLE_GAP = 12;
/** 画面の端から空ける */
const EDGE = 16;
const DEFAULT_SIDES: BubbleSide[] = ["bottom", "top", "right", "left"];
/** 左右に置くときの、いちばん細い幅 */
export const MIN_SIDE_WIDTH = 220;

/**
 * 吹き出しを指す先のすぐ横に置く場所。
 * 向きの順（sides）に、画面に収まる所を探す。狭い画面（narrow）では上・下だけ（指す先の真上か真下）。
 * どこにも収まらない（指す先が画面ほど大きい）ときは、広い方の上か下に、画面の中に収める。
 * 指す先がまるごと画面の外（使う人が画面を動かした）なら offscreen を付けて返す
 * （画面では、吹き出しを画面の下の小さな 1 行にたたんで「案内の場所へ戻る」を出す。第7周 T5：
 *   画面の端に大きいまま残すと、狭い画面で押す所のすぐ下の中身（下書きの 1・2 件目）がどこまで動かしても読めなかった）
 */
export function placeBubbleNear(
  target: Box,
  bubble: { height: number },
  viewport: { width: number; height: number },
  options: { narrow: boolean; sides?: BubbleSide[] },
): BubblePlace {
  const vw = viewport.width;
  const vh = viewport.height;
  const h = bubble.height;
  const sides = (options.sides ?? DEFAULT_SIDES).filter((s) => !options.narrow || s === "top" || s === "bottom");
  const order = sides.length > 0 ? sides : (["bottom", "top"] as BubbleSide[]);
  const bottomEdge = target.top + target.height;
  const rightEdge = target.left + target.width;
  const cx = target.left + target.width / 2;
  const cy = target.top + target.height / 2;
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));
  const vWidth = Math.max(0, Math.min(340, vw - EDGE * 2));
  // 左右に置くときの幅：300 まで。入る所が狭ければ 220 まで細くする（広い画面の右の空いている所に入れるため）
  const rightRoom = vw - EDGE - (rightEdge + BUBBLE_GAP);
  const leftRoom = target.left - BUBBLE_GAP - EDGE;
  const hWidthFor = (room: number) => Math.min(300, room);

  const vertical = (side: "top" | "bottom", top: number): BubblePlace => {
    const left = clamp(cx - vWidth / 2, EDGE, vw - EDGE - vWidth);
    return { top, left, width: vWidth, side, arrow: clamp(cx - left, 16, vWidth - 16), offscreen: null };
  };
  const horizontal = (side: "left" | "right", left: number, width: number): BubblePlace => {
    // 上端を指す先の上端（切り抜きの縁）にそろえる。真ん中にそろえると、上の方のボタンではヘッダーを隠した
    const top = clamp(target.top, EDGE, vh - EDGE - h);
    return { top, left, width, side, arrow: clamp(cy - top, 16, h - 16), offscreen: null };
  };

  // 指す先がまるごと画面の外：吹き出しは画面の端（指す先のある側）に残す
  if (bottomEdge <= 0) return { ...vertical("top", EDGE), offscreen: "above" };
  if (target.top >= vh) return { ...vertical("bottom", Math.max(EDGE, vh - EDGE - h)), offscreen: "below" };

  for (const side of order) {
    if (side === "bottom" && bottomEdge + BUBBLE_GAP + h <= vh - EDGE) return vertical("bottom", bottomEdge + BUBBLE_GAP);
    if (side === "top" && target.top - BUBBLE_GAP - h >= EDGE) return vertical("top", target.top - BUBBLE_GAP - h);
    const fitsTall = h <= vh - EDGE * 2;
    if (side === "right" && fitsTall && rightRoom >= MIN_SIDE_WIDTH) {
      return horizontal("right", rightEdge + BUBBLE_GAP, hWidthFor(rightRoom));
    }
    if (side === "left" && fitsTall && leftRoom >= MIN_SIDE_WIDTH) {
      const width = hWidthFor(leftRoom);
      return horizontal("left", target.left - BUBBLE_GAP - width, width);
    }
  }
  // どこにも収まらない：広い方の上か下に、画面の中に収める（重なることがある）
  const below = vh - bottomEdge;
  const above = target.top;
  if (below >= above) return vertical("bottom", clamp(bottomEdge + BUBBLE_GAP, EDGE, vh - EDGE - h));
  return vertical("top", clamp(target.top - BUBBLE_GAP - h, EDGE, vh - EDGE - h));
}

/**
 * 押す所の真下に置いた吹き出しを、押す所の下に出た知らせ（keepClear）の分だけ下へずらした上端（px）。
 * 画面の下からはみ出す分はずらさない（押す所には重ねない）。真下に置いていなければ、そのまま
 */
export function topBelowNotice(
  place: Pick<BubblePlace, "top" | "side">,
  noticeBelow: number,
  bubbleHeight: number,
  bottomLimit: number,
): number {
  if (place.side !== "bottom" || noticeBelow <= 0) return place.top;
  return Math.max(place.top, Math.min(place.top + noticeBelow, bottomLimit - bubbleHeight));
}

/**
 * 指す先が無い（または画面の外の）とき、画面の下に固定する吹き出しの横の真ん中（px）。
 * プロジェクトの画面では決まったことの列（column）の真ん中に置く。画面の真ん中だと、2 列に並ぶ広い画面で
 * 列の境目をまたいで右の話し合いの列の行頭を隠した（第9周 K1。幅 1280 の 7 歩目で「いま載った」の札が無いとき）。
 * 狭い画面・列が無い画面は画面の真ん中
 */
export function dockCenterX(column: { left: number; width: number } | null, viewportWidth: number): number {
  if (!column || column.width === 0 || viewportWidth < NARROW_WIDTH) return viewportWidth / 2;
  return column.left + column.width / 2;
}

/**
 * 上か下に吹き出しが入るよう、画面を動かす量（px、下へ正）。makeRoom の歩みで使う（第8周 H6）。
 * - sides の上・下のどちらかにもう入るなら 0（動かさない）
 * - 指す先と吹き出しを縦に並べても画面に入らないなら 0（動かしても入らない）
 * - それ以外は、sides の上・下のうち先にあるほうに、ちょうど入るだけ動かす
 *   （下なら指す先を上へ＝正、上なら指す先を下へ＝負）
 */
export function scrollForRoom(
  target: Box,
  bubble: { height: number },
  viewportHeight: number,
  sides: BubbleSide[] = DEFAULT_SIDES,
): number {
  const h = bubble.height;
  const vh = viewportHeight;
  const bottomEdge = target.top + target.height;
  const vertical = sides.filter((s): s is "top" | "bottom" => s === "top" || s === "bottom");
  if (vertical.length === 0) return 0;
  const fits = (side: "top" | "bottom") =>
    side === "bottom" ? bottomEdge + BUBBLE_GAP + h <= vh - EDGE : target.top - BUBBLE_GAP - h >= EDGE;
  if (vertical.some(fits)) return 0;
  if (target.height + BUBBLE_GAP + h > vh - EDGE * 2) return 0;
  if (vertical[0] === "bottom") return Math.ceil(bottomEdge + BUBBLE_GAP + h - (vh - EDGE));
  return Math.floor(target.top - (EDGE + BUBBLE_GAP + h));
}

/**
 * 「使い方を見る」を押したとき、1 歩目を出すために移る画面（今のままでよければ null）。
 * - プロジェクトの中の画面（話し合い・下書き・項目など）：そのプロジェクトの画面
 * - プロジェクトの一覧など：デモのプロジェクト、無ければ一覧の先頭のプロジェクト。どちらも無ければ null
 */
export function restartDestination(
  pathname: string | null,
  found: { demoProjectId: string | null; firstProjectHref: string | null },
): string | null {
  if (isProjectTopPath(pathname)) return null;
  const projectId = projectIdFromPath(pathname);
  if (projectId) return `/projects/${encodeURIComponent(projectId)}`;
  if (found.demoProjectId) return `/projects/${encodeURIComponent(found.demoProjectId)}`;
  return found.firstProjectHref;
}

/**
 * 吹き出しの番号「使い方 1 / 7」。同じ歩みの 2 画面目（alt：1 歩目で題名の欄が開いたあと）は「使い方 1 / 7（続き）」
 * （2 画面とも「1 / 7」で、進んでいないように見えた。第8周 F12）
 */
export function stepCounter(index: number, total: number, alt: boolean): string {
  return `使い方 ${index + 1} / ${total}${alt ? "（続き）" : ""}`;
}
