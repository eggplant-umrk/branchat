// 公開版の確かめ口（/api/health）の中身。
// クラウドの Supabase の無料プランは、7 日間 DB への問い合わせが少ないと止まる。
// GitHub Actions が 1 日 1 回この口を開き、DB を 1 回だけ軽く読む（第8周、ユーザーのお願い）。
// - 書き込まない。表を読まない（DB の時刻を返す関数 health_ping を 1 回呼ぶだけ。migration 0033）
// - 返すのは「ok」と時刻と版の印（commit の短い番号）だけ。失敗したら 503（Actions が失敗になる）
// - 版の印はビルドのときに埋め込む（next.config.ts）。実行のときに git は呼ばない
// - git も環境変数も無いとき（デプロイナウは .git を除外する）は、ソースの中身の印（src-…。scripts/source-version.ts）

/** DB を 1 回読む関数。成功なら null、失敗なら短い理由を返す */
export type PingDb = () => Promise<string | null>;

export type HealthBody = { ok: boolean; time: string; version: string };
export type HealthResult = { status: 200 | 503; body: HealthBody };

/** 版の印が取れなかったときの値 */
export const UNKNOWN_VERSION = "unknown";

/** 受け付ける版の印の形：英数字 7〜12 文字（commit の番号）か、"src-" ＋ 16 進 7 文字（ソースの中身の印） */
const VERSION_PATTERN = /^(?:[0-9A-Za-z]{7,12}|src-[0-9a-f]{7})$/;

/** 版の印の形を確かめる。形が合わなければ "unknown"（変な文字列を返さない） */
export function normalizeVersion(raw: unknown): string {
  if (typeof raw !== "string") return UNKNOWN_VERSION;
  const v = raw.trim();
  return VERSION_PATTERN.test(v) ? v : UNKNOWN_VERSION;
}

/**
 * ビルドのときに版の印を決める環境変数の候補（順に試す）。
 * デプロイナウの資料には commit の番号を渡す環境変数の記載が無い（2026-11-30 に確認）ため、
 * よくある名前を並べている。
 */
export const VERSION_ENV_CANDIDATES = ["GITHUB_SHA", "COMMIT_SHA", "SOURCE_VERSION", "GIT_COMMIT", "GIT_COMMIT_SHA"] as const;

/** 環境変数の値（40 文字の commit の番号など）を短い番号にする。16 進でなければ使わない */
function shortFromEnv(raw: string | undefined): string {
  const v = (raw ?? "").trim();
  return /^[0-9a-f]{7,40}$/i.test(v) ? v.slice(0, 7).toLowerCase() : UNKNOWN_VERSION;
}

/**
 * ビルドのときに版の印を決める。① git の短い番号 ② 環境変数 ③ ソースの中身の印（src-…）④ "unknown" の順。
 * git を呼ぶ部分と中身の印を作る部分は外から渡す（単体テストで偽物にできるように）。失敗したら null を返すか例外を投げる。
 */
export function resolveBuildVersion(
  runGit: () => string | null,
  env: Record<string, string | undefined>,
  sourceVersion: () => string | null = () => null,
): string {
  try {
    const fromGit = normalizeVersion(runGit());
    if (fromGit !== UNKNOWN_VERSION) return fromGit;
  } catch {
    // git が無い・.git が無いときは次を試す
  }
  for (const name of VERSION_ENV_CANDIDATES) {
    const v = shortFromEnv(env[name]);
    if (v !== UNKNOWN_VERSION) return v;
  }
  try {
    const fromSource = normalizeVersion(sourceVersion());
    if (fromSource.startsWith("src-")) return fromSource;
  } catch {
    // 読めなければ unknown
  }
  return UNKNOWN_VERSION;
}

export async function checkHealth(
  pingDb: PingDb,
  now: () => Date = () => new Date(),
  version: unknown = UNKNOWN_VERSION,
): Promise<HealthResult> {
  let problem: string | null;
  try {
    problem = await pingDb();
  } catch {
    problem = "問い合わせに失敗";
  }
  const time = now().toISOString();
  const v = normalizeVersion(version);
  // 理由の中身（エラーの文）は返さない（接続先などが漏れないように）。版の印が "unknown" でも ok は DB だけで決める
  return problem === null
    ? { status: 200, body: { ok: true, time, version: v } }
    : { status: 503, body: { ok: false, time, version: v } };
}
