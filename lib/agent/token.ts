// AI セッションのトークンの形とハッシュ。
// トークンの値はデータベース（RPC issue_agent_token）が作り、sha256 のハッシュだけを保存する。
// ここでも同じ計算（UTF-8 の sha256 を 16 進）をして、RPC にはハッシュだけを渡す。
// トークンの値そのものはログ・エラーの文言・応答に入れない。

import { createHash } from "node:crypto";

/** トークンの形：bca_ + 64 文字の 16 進 */
export const AGENT_TOKEN_RE = /^bca_[0-9a-f]{64}$/;

/** Authorization: Bearer <トークン> から値を取り出す。形が違えば null */
export function readBearerToken(header: string | null | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  if (!match) return null;
  const token = match[1];
  return AGENT_TOKEN_RE.test(token) ? token : null;
}

/** sha256(UTF-8) の 16 進。migration 0016 の encode(sha256(convert_to(token, 'UTF8')), 'hex') と同じ */
export function hashAgentToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}
