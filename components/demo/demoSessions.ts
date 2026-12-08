"use client";

// デモの 2 つのセッションをブラウザに覚えて入れ替える（第7周。考え方は demoPerspective.ts の先頭）。
// - 覚える場所は localStorage（branchchat:demo-sessions）。読めない・書けない環境では切り替えが出ないだけ
// - 入れ替えは supabase.auth.setSession。入れ替える前に、いま使っているセッションを覚え直す
//   （リフレッシュのトークンは使うたびに新しくなるので、古いものを覚えたままにしない）
// - 2 人目は signInAnonymously で作る（匿名ログインのレート制限・hook をそのまま通る。サーバーに作る口は無い）

import type { Session } from "@supabase/supabase-js";
import type { TypedSupabaseClient } from "@/lib/supabase/client";
import type { DemoScene } from "@/lib/types/database";
import {
  DEMO_SESSIONS_EVENT,
  DEMO_SESSIONS_STORAGE_KEY,
  EMPTY_DEMO_SESSIONS,
  currentPerspective,
  needsPartner,
  parseDemoSessions,
  perspectiveLabels,
  type DemoSessions,
  type Perspective,
  type StoredSession,
} from "./demoPerspective";

export function readDemoSessions(): DemoSessions {
  try {
    return parseDemoSessions(window.localStorage.getItem(DEMO_SESSIONS_STORAGE_KEY));
  } catch {
    return { ...EMPTY_DEMO_SESSIONS };
  }
}

export function writeDemoSessions(sessions: DemoSessions): void {
  try {
    window.localStorage.setItem(DEMO_SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
  } catch {
    // 覚えられないときは、切り替えが出ないだけ
  }
  try {
    window.dispatchEvent(new Event(DEMO_SESSIONS_EVENT));
  } catch {
    // 知らせられなくても、次に画面を開いたときに読み直す
  }
}

/** ログアウト・24 時間で消えたとき：覚えたトークンを捨てる */
export function clearDemoSessions(): void {
  try {
    window.localStorage.removeItem(DEMO_SESSIONS_STORAGE_KEY);
  } catch {
    // 捨てられなくても、次に入ったときに上書きする
  }
  try {
    window.dispatchEvent(new Event(DEMO_SESSIONS_EVENT));
  } catch {
    // 同上
  }
}

function toStored(session: Session): StoredSession {
  return { userId: session.user.id, accessToken: session.access_token, refreshToken: session.refresh_token };
}

/** いま使っているセッションを、その人の欄に覚え直す（どちらでもない人なら何もしない） */
async function rememberCurrent(supabase: TypedSupabaseClient, sessions: DemoSessions): Promise<DemoSessions> {
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session) return sessions;
  const p = currentPerspective(sessions, session.user.id);
  if (!p) return sessions;
  return { ...sessions, [p]: toStored(session), active: p };
}

async function applyStored(
  supabase: TypedSupabaseClient,
  stored: StoredSession,
): Promise<StoredSession | null> {
  const { data, error } = await supabase.auth.setSession({
    access_token: stored.accessToken,
    refresh_token: stored.refreshToken,
  });
  if (error || !data.session || data.session.user.id !== stored.userId) return null;
  return toStored(data.session);
}

/**
 * 視点を切り替える。うまくいけば true（呼んだ側で画面を読み込み直す）。
 * 相手のセッションが使えなくなっていたら（24 時間で消えた など）、相手を忘れて false
 */
export async function switchPerspective(supabase: TypedSupabaseClient, target: Perspective): Promise<boolean> {
  let sessions = await rememberCurrent(supabase, readDemoSessions());
  const stored = sessions[target];
  if (!stored) return false;
  const fresh = await applyStored(supabase, stored);
  if (!fresh) {
    // 入れ替えに失敗した：元のセッションに戻しておく
    const back = sessions[sessions.active];
    if (back && back.userId !== stored.userId) await applyStored(supabase, back);
    sessions = target === "member" ? { ...sessions, member: null, memberProjectId: null } : sessions;
    writeDemoSessions(sessions);
    return false;
  }
  writeDemoSessions({ ...sessions, [target]: fresh, active: target });
  return true;
}

/**
 * デモの入口で最初に呼ぶ：2 人目（出す側）でログインしていたら、反映する側（デモを作った人）に戻す。
 * デモを作る・入り直すのは反映する側だけ（2 人目は DB でも demo_partner で断られる）。
 * 戻せなかったら false（呼んだ側でログアウトして入り直す）
 */
export async function ensureOwnerSession(supabase: TypedSupabaseClient): Promise<boolean> {
  const sessions = await rememberCurrent(supabase, readDemoSessions());
  const { data } = await supabase.auth.getSession();
  const now = data.session?.user.id;
  if (!now || currentPerspective(sessions, now) !== "member") {
    writeDemoSessions(sessions);
    return true;
  }
  if (!sessions.owner) return false;
  const fresh = await applyStored(supabase, sessions.owner);
  if (!fresh) return false;
  writeDemoSessions({ ...sessions, owner: fresh, active: "owner" });
  return true;
}

/**
 * デモのプロジェクトを開く前に呼ぶ：営業・PTA なら、出す側の 2 人目を同じプロジェクトのメンバーにする。
 * - 前に作った 2 人目を覚えていれば、その人を入れ直す（新しく作らない＝匿名ログインの回数を増やさない）
 * - 覚えていなければ signInAnonymously で作る
 * どの場合も、最後は反映する側のセッションに戻す。2 人目を用意できなくてもデモは開く（切り替えが出ないだけ）。
 * 反映する側に戻せなかったときだけ false
 */
export async function preparePartner(
  supabase: TypedSupabaseClient,
  projectId: string,
  scene: DemoScene,
): Promise<boolean> {
  const { data: start } = await supabase.auth.getSession();
  if (!start.session) return true;
  let sessions: DemoSessions = readDemoSessions();
  // デモを作った人（反映する側）。ほかの人を覚えていたら入れ替える
  if (sessions.owner?.userId !== start.session.user.id) {
    sessions = { ...EMPTY_DEMO_SESSIONS, member: sessions.member };
  }
  sessions = { ...sessions, owner: toStored(start.session), projectId, scene, active: "owner" };

  if (!needsPartner(scene) || (sessions.member && sessions.memberProjectId === projectId)) {
    writeDemoSessions(sessions);
    return true;
  }

  const { data: code, error: codeError } = await supabase.rpc("issue_demo_partner_code", { p_project_id: projectId });
  if (codeError || !code) {
    writeDemoSessions({ ...sessions, memberProjectId: null });
    return true;
  }

  const owner = sessions.owner!;
  let member: StoredSession | null = null;
  try {
    // 前の 2 人目を入れ直す
    if (sessions.member) {
      const reused = await applyStored(supabase, sessions.member);
      if (reused) {
        const { error } = await supabase.rpc("join_demo_project", { p_code: code });
        if (!error) {
          const { data } = await supabase.auth.getSession();
          member = data.session ? toStored(data.session) : reused;
        }
      }
    }
    // 新しく作る
    if (!member) {
      // 表示名は役割の名前だけ（「（あなた）」は画面の側で付ける。0031）
      const name = perspectiveLabels(scene)?.member ?? "出す側";
      const { error: signInError } = await supabase.auth.signInAnonymously({
        options: { data: { display_name: name } },
      });
      if (!signInError) {
        const { error } = await supabase.rpc("join_demo_project", { p_code: code });
        const { data } = await supabase.auth.getSession();
        if (!error && data.session) member = toStored(data.session);
      }
    }
  } catch {
    member = null;
  }

  // 反映する側に戻す
  const back = await applyStored(supabase, owner);
  if (!back) return false;
  writeDemoSessions({
    ...sessions,
    owner: back,
    member: member ?? sessions.member,
    memberProjectId: member ? projectId : null,
    active: "owner",
  });
  return true;
}
