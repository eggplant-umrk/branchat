# Slack への知らせ（持ち主が手でやる手順）

書いた日：2026-11-29（担当 SN）。案は `docs/product/slack-plan.md` の案 C。決めた理由は `docs/decisions.md`。

## 何が届くか
- 「確かめ待ちの反映のお願いが出た」「決まったことに反映した」の 2 つだけ。Slack から branchat へ書き込むことはできない（一方通行）
- 全部のプロジェクトの分が 1 つのチャンネルに届く。**デモのプロジェクトの分は届かない**
- 中身の例

```
【A 社の案件】確かめ待ちの反映のお願いが出ました
話し合い：A 社の値引き
出した人：田中
項目：7 件
・足す：値引きは 5% まで
・変える：納期
（5 件まで）
ほか 2 件
反映のお願いを開く（リンク）
```

- メールアドレスは送らない（表示名だけ）。チャンネルの全員に題名が見えるので、branchat のメンバーだけのチャンネルを選ぶ

## 手順（10 分ほど。お金はかからないが、無料プランのアプリの枠 10 個のうち 1 つを使う）
1. https://api.slack.com/apps で「Create New App」→「From scratch」。名前は「branchat」、ワークスペースを選ぶ
2. 左の「Incoming Webhooks」で有効にし、「Add New Webhook to Workspace」→ 届けるチャンネルを選んで許可する
3. 出てきた Webhook の URL（`https://hooks.slack.com/services/...`）をコピーする。**この URL は秘密**（知っている人はだれでもそのチャンネルに書ける）。チャットや commit に貼らない
4. 手元：`.env.local` に `SLACK_WEBHOOK_URL=<コピーした URL>` を足して、開発サーバーを起動し直す
5. 公開版：デプロイナウのダッシュボードの「環境変数」タブに `SLACK_WEBHOOK_URL`（コピーした URL）と `SLACK_LINK_ORIGIN`（`https://branchat.lolipop-now.app`）を入れ、push で反映する
6. ふつうのプロジェクト（デモでないもの）で「確かめてもらう」→「反映する」を押し、チャンネルに 2 つ届くことを見る

止めたいとき：`SLACK_WEBHOOK_URL` を空にする（または Slack のアプリの画面で Webhook を消す）。URL が漏れたときは、Slack のアプリの画面で Webhook を消して作り直す。

公式の文書：https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks

## しくみ（作る人向け）
- 画面（`components/merge/MergeScreen.tsx`）が「確かめてもらう」「反映する」に成功したあと、`/api/slack/notify` を結果を待たずに呼ぶ（`components/merge/notifySlack.ts`）
- Route Handler（`app/api/slack/notify/route.ts`・`lib/slack/handler.ts`）が、ログイン中の人の権限で反映のお願いを読み直し、本当に今その状態になったもの（10 分以内）だけを送る。反映したほうは反映した本人が呼んだときだけ
- URL が無い・デモ・送るのに失敗した、のどれでも反映そのものには影響しない（失敗はサーバーの記録に状態だけを残す。URL は残さない）
- 届かない場合：画面を通らない反映（データベースを直接変えたとき）、送る前にブラウザが閉じたとき、`decide_from_message`（発言から直接決まったことにする近道）は知らせない
