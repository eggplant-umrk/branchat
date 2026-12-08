// 受け取った「前回の時刻」を、タブごと（sessionStorage）・プロジェクトごとに覚えておく入れ物。
//
// touch_project_visit は前回の時刻を返すと同時に今の時刻へ書き換えるので、読み込み直すと
// 「前回」がさっき開いた時刻になり、変化の一覧が消えてしまう。
// そこで最初に受け取った時刻をここに置き、同じタブで読み込み直したときはそれを使う。
// sessionStorage が使えない（プライベートブラウズ・保存の禁止など）ときは、何も覚えずに動く。
// 第8周 H6：人ごとにも分けて覚える（sinceScope）。デモの視点の切り替えは同じタブで 2 つのアカウントを入れ替えるので、
// プロジェクトだけで分けていると、PM（会長）の画面が営業（役員）の「前回」を使い、2 人の区切りが混ざっていた。

const KEY_PREFIX = "branchchat:digest-since:";

/**
 * 覚えた時刻を使い回す長さ。これより前に覚えたものは使わず、もう一度「開いた」を記録して新しい前回を受け取る。
 * 第3周の確かめで、タブを開いたまま夜を越すと朝に F5 しても「前回から」が進まない不具合が出たため（覚えた時刻を無期限に使っていた）。
 * 読み込み直しや、ほかの画面へ行って戻る程度なら同じ一覧が出る長さにしている。
 */
export const STORED_SINCE_MAX_AGE_MS = 30 * 60 * 1000;

/**
 * 覚える単位（プロジェクト × 人）。人が分からないときはプロジェクトだけ。
 * readStoredSince・storeSince の 1 つ目にはこれを渡す
 */
export function sinceScope(projectId: string, userId: string | null | undefined): string {
  return userId ? `${projectId}:${userId}` : projectId;
}

export type SinceStorage = Pick<Storage, "getItem" | "setItem">;

/** 覚えている前回の時刻。since が null なのは「初めて開いた」を覚えているとき */
export type StoredSince = { since: string | null };

function sessionStorageOrNull(): SinceStorage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** 覚えている前回の時刻を読む。無い・読めない・形が違う・古すぎる（覚えた時刻が無いものも含む）ときは null */
export function readStoredSince(
  scope: string,
  storage: SinceStorage | null = sessionStorageOrNull(),
  nowMs: number = Date.now(),
): StoredSince | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(KEY_PREFIX + scope);
    if (raw === null) return null;
    const value: unknown = JSON.parse(raw);
    if (value && typeof value === "object" && "since" in value) {
      const { since, storedAt } = value as { since: unknown; storedAt?: unknown };
      if (typeof storedAt !== "number" || nowMs - storedAt > STORED_SINCE_MAX_AGE_MS || storedAt > nowMs) {
        return null;
      }
      if (since === null || typeof since === "string") return { since };
    }
    return null;
  } catch {
    return null;
  }
}

/** 前回の時刻を覚える。書けなければ何もしない */
export function storeSince(
  scope: string,
  since: string | null,
  storage: SinceStorage | null = sessionStorageOrNull(),
  nowMs: number = Date.now(),
): void {
  if (!storage) return;
  try {
    storage.setItem(KEY_PREFIX + scope, JSON.stringify({ since, storedAt: nowMs }));
  } catch {
    // 容量いっぱい・保存の禁止など。覚えられなくても画面は動く
  }
}
