// 反映のお願いが「確かめ待ち」になった・「反映した」あとに、サーバーへ Slack の知らせを頼む。
// 結果は待たず、失敗しても何も出さない（反映そのものは終わっているので止めない）。
// Webhook の URL はサーバーだけが持つ（ここからは /api/slack/notify を呼ぶだけ）。

export type SlackNotifyEvent = "opened" | "merged";

export function notifySlack(
  mergeRequestId: string,
  event: SlackNotifyEvent,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): void {
  try {
    void fetchImpl("/api/slack/notify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mergeRequestId, event }),
      // 反映のあとすぐ別の画面へ移っても、送り終わるまで続ける
      keepalive: true,
    }).catch(() => {});
  } catch {
    // fetch が無い・すぐに例外を投げたときも、反映の流れは止めない
  }
}
