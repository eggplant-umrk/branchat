// Slack への知らせ（Incoming Webhook、一方通行）。サーバー側だけで使う。
// 「反映のお願いが出た（確かめ待ちになった）」「反映した」の 2 つだけを、1 つのチャンネルに送る。
// Webhook の URL は環境変数 SLACK_WEBHOOK_URL（NEXT_PUBLIC_ を付けない）。無ければ何もしない。
// 送るのに失敗しても例外を投げない（反映そのものは止めない）。失敗は記録だけ（URL は記録しない）。
// 公式の文書：https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks

export type SlackEvent = "opened" | "merged";

export type SlackItemOp = "add" | "update" | "close";

export type SlackNotifyInput = {
  event: SlackEvent;
  projectName: string;
  branchTitle: string;
  /** 出した人（opened）・反映した人（merged）の表示名。メールアドレスは渡さない */
  actorName: string;
  items: { op: SlackItemOp; title: string }[];
  /** 反映のお願いの画面の URL */
  link: string;
};

/** 題名を何件まで並べるか（多ければ「ほか N 件」） */
export const SLACK_ITEM_LIMIT = 5;

const OP_LABEL: Record<SlackItemOp, string> = { add: "足す", update: "変える", close: "終える" };

/** Slack の文字の決まり（&・<・> だけを置き換える）。題名にリンクの書き方を混ぜられないように */
export function escapeSlack(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** 1 行に収める（改行をつぶし、長すぎる題名は切る） */
function oneLine(text: string, max = 80): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const chars = Array.from(flat);
  return chars.length > max ? `${chars.slice(0, max).join("")}…` : flat;
}

/** 送る中身（Incoming Webhook の JSON。text だけ） */
export function buildSlackMessage(input: SlackNotifyInput): { text: string } {
  const project = escapeSlack(oneLine(input.projectName) || "（名前なし）");
  const branch = escapeSlack(oneLine(input.branchTitle) || "（題名なし）");
  const actor = escapeSlack(oneLine(input.actorName, 40) || "メンバー");
  const head =
    input.event === "opened"
      ? `【${project}】確かめ待ちの反映のお願いが出ました`
      : `【${project}】決まったことに反映しました`;
  const who = input.event === "opened" ? `出した人：${actor}` : `反映した人：${actor}`;
  const lines = [head, `話し合い：${branch}`, who, `項目：${input.items.length} 件`];
  for (const item of input.items.slice(0, SLACK_ITEM_LIMIT)) {
    lines.push(`・${OP_LABEL[item.op]}：${escapeSlack(oneLine(item.title) || "（題名なし）")}`);
  }
  const rest = input.items.length - SLACK_ITEM_LIMIT;
  if (rest > 0) lines.push(`ほか ${rest} 件`);
  const linkLabel = input.event === "opened" ? "反映のお願いを開く" : "反映のお願いを見る";
  lines.push(`<${input.link}|${linkLabel}>`);
  return { text: lines.join("\n") };
}

/** 環境変数から Webhook の URL を読む。空・https でないものは「無い」とみなす */
export function readSlackWebhookUrl(value: string | undefined = process.env.SLACK_WEBHOOK_URL): string | null {
  const v = value?.trim();
  if (!v) return null;
  try {
    return new URL(v).protocol === "https:" ? v : null;
  } catch {
    return null;
  }
}

/**
 * Webhook へ送る。送れたら true、URL が無い・失敗したら false（例外は投げない）。
 * 失敗の記録には URL を出さない（URL そのものが秘密のため）。
 */
export async function postToSlack(
  webhookUrl: string | null,
  payload: { text: string },
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (!webhookUrl) return false;
  try {
    const res = await fetchImpl(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      console.error(`Slack への知らせに失敗しました（状態 ${res.status}）`);
      return false;
    }
    return true;
  } catch (e) {
    console.error(`Slack への知らせに失敗しました（${e instanceof Error ? e.name : "不明"}）`);
    return false;
  }
}
