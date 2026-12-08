// POST /api/slack/notify の中身（Route Handler から呼ぶ。テストのため読み込みと送信は外から渡す）。
// 画面が「確かめてもらう」「反映する」に成功したあとに呼ぶ。呼ぶ側は結果を待たない。
// ここでは、ログイン中の人の権限（RLS が効く）で反映のお願いを読み直し、本当にその状態になったものだけを送る。

import { buildSlackMessage, postToSlack, type SlackEvent, type SlackItemOp } from "./notify";

export type SlackMergeRequestInfo = {
  id: string;
  status: "draft" | "open" | "merged" | "rejected";
  openedAt: string | null;
  mergedAt: string | null;
  mergedBy: string | null;
  branchId: string;
  branchTitle: string;
  projectId: string;
  projectName: string;
  isDemo: boolean;
  items: { op: SlackItemOp; title: string }[];
};

export type SlackNotifyDeps = {
  webhookUrl: string | null;
  /** ログイン中の人（いなければ null） */
  getUser: () => Promise<{ id: string; displayName: string } | null>;
  /** 反映のお願いを読む（読めなければ null。RLS でメンバーでない人には見えない） */
  load: (mergeRequestId: string) => Promise<SlackMergeRequestInfo | null>;
  /** リンクのオリジン（例：https://branchat.lolipop-now.app） */
  origin: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** 同じ知らせを 2 回送らないための記録（サーバーのプロセスの中だけ） */
  sentKeys?: Set<string>;
};

/** 状態が変わってから何分までなら送るか（古い反映のお願いを呼び直して送らせない） */
export const SLACK_NOTIFY_WINDOW_MS = 10 * 60 * 1000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const defaultSentKeys = new Set<string>();

type Result = { sent: boolean; reason?: string };

function json(body: Result | { error: string }, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function recent(at: string | null, now: number): boolean {
  if (!at) return false;
  const t = Date.parse(at);
  return Number.isFinite(t) && now - t <= SLACK_NOTIFY_WINDOW_MS && t - now <= 60_000;
}

export async function handleSlackNotify(request: Request, deps: SlackNotifyDeps): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "送る中身が読めません。" }, 400);
  }
  const { mergeRequestId, event } = (body ?? {}) as { mergeRequestId?: unknown; event?: unknown };
  if (typeof mergeRequestId !== "string" || !UUID_RE.test(mergeRequestId)) {
    return json({ error: "反映のお願いの番号が正しくありません。" }, 400);
  }
  if (event !== "opened" && event !== "merged") {
    return json({ error: "知らせの種類が正しくありません。" }, 400);
  }

  // URL が無ければ何もしない（エラーにしない）
  if (!deps.webhookUrl) return json({ sent: false, reason: "not_configured" });

  const user = await deps.getUser();
  if (!user) return json({ error: "ログインしてください。" }, 401);

  const info = await deps.load(mergeRequestId);
  if (!info) return json({ error: "反映のお願いが見つかりません。" }, 404);

  // デモのプロジェクトは送らない（審査員のデモで知らせがあふれないように）
  if (info.isDemo) return json({ sent: false, reason: "demo" });

  const now = (deps.now ?? Date.now)();
  const ev: SlackEvent = event;
  const ok =
    ev === "opened"
      ? info.status === "open" && recent(info.openedAt, now)
      : info.status === "merged" && info.mergedBy === user.id && recent(info.mergedAt, now);
  if (!ok) return json({ sent: false, reason: "not_applicable" });

  const sentKeys = deps.sentKeys ?? defaultSentKeys;
  const key = `${info.id}:${ev}`;
  if (sentKeys.has(key)) return json({ sent: false, reason: "already_sent" });
  sentKeys.add(key);

  const origin = deps.origin.replace(/\/+$/, "");
  const link = `${origin}/projects/${info.projectId}/branches/${info.branchId}/merge`;
  const payload = buildSlackMessage({
    event: ev,
    projectName: info.projectName,
    branchTitle: info.branchTitle,
    actorName: user.displayName,
    items: info.items,
    link,
  });
  const sent = await postToSlack(deps.webhookUrl, payload, deps.fetchImpl);
  // 失敗したら、あとで呼び直されたときに送れるよう記録を外す
  if (!sent) sentKeys.delete(key);
  return json(sent ? { sent: true } : { sent: false, reason: "send_failed" });
}
