// デモの視点の切り替え（第7周）。画面に依らない部分だけ（単体テストで確かめる：tests/unit/demo-perspective.test.ts）。
// デモに入ると 2 つのアカウントを用意する（migration 20261129000030_demo_perspective）。
//   owner ：確かめて反映する側（デモに入った人。今までどおりプロジェクトの管理する人）
//   member：反映のお願いを出す側（同じブラウザが 2 つ目の匿名ログインで作る）
// 2 つのセッション（アクセスとリフレッシュのトークン）をブラウザに覚え、ヘッダーの切り替えで入れ替える。
// 個人開発者（dev）は切り替え無し（出す側は AI セッション）。

import type { DemoScene } from "@/lib/types/database";

export type Perspective = "owner" | "member";

/** ブラウザに覚える 2 つのセッションのキー（branchchat:demo- で始める） */
export const DEMO_SESSIONS_STORAGE_KEY = "branchchat:demo-sessions";

/** 切り替えの部品に、覚えたものが変わったことを同じタブで知らせる合図 */
export const DEMO_SESSIONS_EVENT = "branchchat:demo-sessions";

export type StoredSession = {
  userId: string;
  accessToken: string;
  refreshToken: string;
};

export type DemoSessions = {
  /** いま開いているデモのプロジェクト（owner が作ったもの） */
  projectId: string | null;
  scene: DemoScene | null;
  owner: StoredSession | null;
  member: StoredSession | null;
  /** member が入っているプロジェクト（projectId と同じときだけ切り替えを出す） */
  memberProjectId: string | null;
  active: Perspective;
};

export const EMPTY_DEMO_SESSIONS: DemoSessions = {
  projectId: null,
  scene: null,
  owner: null,
  member: null,
  memberProjectId: null,
  active: "owner",
};

/** 場面ごとの役割の名前（画面の「視点：営業 ⇄ PM」）。dev は切り替え無しなので null */
export function perspectiveLabels(scene: DemoScene | null): Record<Perspective, string> | null {
  if (scene === "pta") return { member: "役員", owner: "会長" };
  if (scene === "sales") return { member: "営業", owner: "PM" };
  return null;
}

/**
 * それぞれの視点でできること（言葉は useWords を通して出す）。
 * 第8周 F8：PC・スマホとも「営業＝反映のお願いを出す人／PM＝確かめて反映する人」の言い方にそろえた（前は「〜する側」）
 */
export const PERSPECTIVE_ROLE: Record<Perspective, string> = {
  member: "反映のお願いを出す人",
  owner: "確かめて反映する人",
};

/** 視点の説明の一行：「営業＝反映のお願いを出す人／PM＝確かめて反映する人」（PTA は役員・会長） */
export function perspectiveSummary(labels: Record<Perspective, string>): string {
  return `${labels.member}＝${PERSPECTIVE_ROLE.member}／${labels.owner}＝${PERSPECTIVE_ROLE.owner}`;
}

/**
 * デモに入ったとき、最初に開く視点。使い方の案内（第7周 T5）が出す側から始まる本筋の 1 周なので、出す側
 * （持ち主の決まり：案内を作り直したら営業から始める）。2 人目を用意できなかったときは反映する側のまま
 */
export const DEFAULT_PERSPECTIVE: Perspective = "member";

/** 2 人目を作る場面か（dev は AI セッションが出す側なので作らない） */
export function needsPartner(scene: DemoScene | null): boolean {
  return perspectiveLabels(scene) !== null;
}

function parseSession(value: unknown): StoredSession | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.userId !== "string" || typeof v.accessToken !== "string" || typeof v.refreshToken !== "string") {
    return null;
  }
  if (!v.userId || !v.accessToken || !v.refreshToken) return null;
  return { userId: v.userId, accessToken: v.accessToken, refreshToken: v.refreshToken };
}

function parseScene(value: unknown): DemoScene | null {
  return value === "sales" || value === "pta" || value === "dev" ? value : null;
}

/** 覚えていたものを読む。読めない所は捨てる（壊れていても切り替えが出ないだけ） */
export function parseDemoSessions(raw: string | null): DemoSessions {
  if (!raw) return { ...EMPTY_DEMO_SESSIONS };
  try {
    const v = JSON.parse(raw) as Record<string, unknown> | null;
    if (!v || typeof v !== "object") return { ...EMPTY_DEMO_SESSIONS };
    const owner = parseSession(v.owner);
    const member = parseSession(v.member);
    return {
      projectId: typeof v.projectId === "string" ? v.projectId : null,
      scene: parseScene(v.scene),
      owner,
      member: member && owner && member.userId === owner.userId ? null : member,
      memberProjectId: member && typeof v.memberProjectId === "string" ? v.memberProjectId : null,
      active: v.active === "member" && member ? "member" : "owner",
    };
  } catch {
    return { ...EMPTY_DEMO_SESSIONS };
  }
}

/**
 * 切り替えを出すか。出すのは次のときだけ
 * - 切り替えのある場面（営業・PTA）で、2 人とも覚えていて、2 人目が今のデモのプロジェクトに入っている
 * - いまログインしている人が、そのどちらか
 */
export function canSwitch(sessions: DemoSessions, currentUserId: string | null | undefined): boolean {
  if (!currentUserId || !needsPartner(sessions.scene)) return false;
  const { owner, member } = sessions;
  if (!owner || !member || !sessions.projectId || sessions.memberProjectId !== sessions.projectId) return false;
  return currentUserId === owner.userId || currentUserId === member.userId;
}

/** いまログインしている人がどちらの視点か（どちらでもなければ null） */
export function currentPerspective(sessions: DemoSessions, currentUserId: string | null | undefined): Perspective | null {
  if (!currentUserId) return null;
  if (sessions.owner?.userId === currentUserId) return "owner";
  if (sessions.member?.userId === currentUserId) return "member";
  return null;
}

/** 相手の視点 */
export function otherPerspective(p: Perspective): Perspective {
  return p === "owner" ? "member" : "owner";
}
