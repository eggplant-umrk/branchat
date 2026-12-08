// シードと E2E で共通に使う値（ローカルの確認専用。本番では使わない）

/** シード用ユーザーのパスワード。環境変数 SEED_PASSWORD、無ければ既定値。
 *  dotenv を読んだ後に呼ぶこと（呼んだ時点の環境変数を見る） */
export function seedPassword(): string {
  return process.env.SEED_PASSWORD || "seed-password-local-only";
}

export const SEED_PROJECT_NAME = "シード：新サービスの立ち上げ";
export const SEED_USERS = [
  { email: "alice@example.com", displayName: "Alice" },
  { email: "bob@example.com", displayName: "Bob" },
] as const;
export const SEED_BRANCH_WITH_PARENT = "料金プランをどうするか";
export const SEED_BRANCH_STANDALONE = "リリース日の相談";
