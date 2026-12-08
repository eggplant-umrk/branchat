# branchat

**Slack の代わりに使える、決まったことが流れないチャット。**
話し合いはふつうのチャットのまま、決まったことだけを 1 つの一覧に残します。
「branchat」は branch（枝）と chat の造語です（リポジトリ名・フォルダ名は `branchchat` のまま）。

- 公開版：https://branchat.lolipop-now.app （「デモで入る」で、登録なしに見本のデータ入りで試せます）
- デモ動画：https://youtu.be/q9DoiC5J-h0

## きっかけ

実務で作業していたとき、チームのやり取りには Slack を使っていました。話はどんどん流れていき、あとから「どこで決まったのか」をたどれません。「今の時点で何が確定しているのか」も分かりにくいままでした。

同じことは、営業の商談や、PTA・自治会の役員会（「去年は何を決めたっけ？」）でも起きます。エンジニアには git という答え（変更を一覧に反映し、記録を残す）がありますが、仕事をする人の多くはエンジニアではありません。

そこで、git の考え方はそのままに、**画面には git の言葉を 1 つも出さない**チャットにしました。

## 主な機能

| 画面の言葉 | git でいうと | できること |
|---|---|---|
| 決まったこと | main | 決定・やること・保留を、担当と期限つきで 1 つの一覧に残す |
| 話し合い | ブランチ | 議題ごとに会話を分ける。一覧の項目から切り出すこともできる |
| 反映のお願い | マージ依頼 | 話し合いの結論を「決まったこと」に載せる前に確かめる |
| 反映する | マージ | 一覧に載せる。いつ・どの話し合いで変わったかの履歴が残る |

- **発言から「決まったことにする」**：発言の下のボタンから、そのまま一覧に載せられる
- **AI の下書き**：話し合いの会話から「決まったことの下書き」を AI が作る。人は確かめて「反映する」を押すだけ
- **議事録の取り込み**：貼り付けた議事録から、AI が論点と候補を出す
- **だれの番か・放置の知らせ**：自分が答える番の項目や、しばらく動いていない話し合いが目に入る
- **前回からの変化**：前に開いたときから何が変わったかが、開いた画面の上に出る
- **リアルタイム**：同じ話し合いを開いている人の発言が、すぐに届く
- **反映のお願いの一覧・コメント・ぶつかりの警告**：出ている反映のお願いを一覧で見られる。項目ごとにコメントを付けられる。同じ項目を変えようとしている別の反映のお願いや、出したあとに先に反映された変更があると警告が出る（反映は止めずに知らせるだけ）
- **変わった記録と取り消し**：「決まったこと」がいつ・どの話し合いで変わったかを、さかのぼって見られる。記録の 1 件ずつ、その変更を取り消せる（git でいうリバート）
- **未読の印**：前に見たあとに発言が増えた話し合いに印が付く。スマホでは、画面の上の 1 行から印の所へ飛べる
- **エンジニアモード**：画面の言葉を git の言葉（main・ブランチ・マージ依頼など）に切り替えて表示する
- **Slack への通知**：環境変数 `SLACK_WEBHOOK_URL`（Incoming Webhook）を入れると、「反映のお願いが出た」「反映した」を 1 つのチャンネルに送る。デモのプロジェクトからは送らない
- **AI が無くても動く**：AI を使うのは下書きと議事録の取り込みだけ。AI が使えなくても、ほかの機能はそのまま使える。デモの使い方の案内も、AI が答えないときは見本の下書きを入れて、止まらずに先へ進む

### デモ

公開版の「デモで入る」から、営業・PTA・開発者の 3 つの場面を、登録なしで試せます。

- **視点の切り替え**：営業と PTA の場面では、ヘッダーの切り替えで「反映のお願いを出す人」（例：営業）と「反映する人」（例：PM）を行き来できる。1 人で、出す側と受ける側の両方を体験できる
- **使い方の案内**：場面ごとに、押す所を順に案内する（飛ばせる）

作るときに大事にしたのは「足さないこと」です。新しい機能は 1 回に 1 つまで。足す前に「使わない人の邪魔にならないか」を確かめ、重なった入口や設定の欄はむしろ減らしました。

## 技術

![branchat の仕組み：ブラウザ → Next.js（ロリポップ！デプロイナウ）→ Supabase。AI は Next.js のサーバーから呼ぶ。チャットの即時反映はブラウザと Supabase Realtime が直接つながる](docs/architecture/stack-diagram.png)

- **画面と API**：Next.js 16（App Router・TypeScript・`output: 'standalone'`）、Tailwind CSS 4
- **データ・ログイン・即時反映**：Supabase（Auth・Postgres・Realtime）。権限は行単位のセキュリティ（RLS）で守る
- **AI**：Google の Gemini と Anthropic の Claude を環境変数で切り替える。公開版は Gemini が主で、答えないときだけ Claude。AI はサーバー側の API（`app/api/...`）からだけ呼び、キーはブラウザに出さない
- **公開**：ロリポップ！デプロイナウの GitHub 連携（main に入ると公開版が更新される）
- **テスト**：単体テスト（node:test）、DB のテスト（pgTAP。Docker 無しでも PGlite で流せる）、画面の通し（Playwright）

## 動かし方（ローカル）

前提：Node.js 24、Docker Desktop（ローカルの Supabase の起動に要る）

```powershell
npm install
npx supabase start          # 初回はイメージの取得に時間がかかる
npx supabase status         # URL とキーが表示される
```

`.env.local.example` を `.env.local` にコピーし、`supabase status` の値を入れる（`.env.local` は commit しない）。

| 項目 | supabase status の表示 |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | API URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key（または anon key） |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret key（または service_role key）※シード用。ブラウザに出さない |

```powershell
npx supabase db reset       # migrations を流し直す
npm run seed                # 見本のデータ（ユーザー 2 人・プロジェクト・一覧・話し合い・発言）
npm run dev                 # http://localhost:3000
```

### 見本のデータ

`npm run seed` で、ローカルの Supabase に次を入れる（何度流しても同じ状態になる。ローカル以外には流れないようにしてある）。

- ユーザー：`alice@example.com`（owner）、`bob@example.com`（member）
- パスワード：環境変数 `SEED_PASSWORD`。無ければ `scripts/seed-constants.ts` の既定値（ローカル確認専用）

### AI を使うとき

`.env.local` に、使う方のキーを入れる（両方とも無くても、AI 以外は動く）。

| 使う AI | 入れるもの |
|---|---|
| Claude（コードの既定） | `AI_PROVIDER=claude`、`ANTHROPIC_API_KEY` |
| Gemini | `AI_PROVIDER=gemini`、`GEMINI_API_KEY` |

- 使いすぎを防ぐ上限がある：1 日の金額（`AI_DAILY_COST_LIMIT_USD`）、1 人 1 日の回数（`AI_DAILY_LIMIT`）、デモの人の回数（`AI_DEMO_DAILY_LIMIT`）。超えると AI を呼ばずに日本語で知らせる
- `GET /api/ai/health`（ログインが要る）で、選ばれている AI・モデル・キーがあるか（true/false）が分かる。キーの値は返さない
- 項目の説明はすべて `.env.local.example` にある

## 確かめ方

```powershell
npm run typecheck           # 型チェック
npm run lint
npm run test:unit           # 単体テスト
npm run db:test:pglite      # DB のテスト（Docker 無しで流れる）
npm run db:test             # DB のテスト（supabase start が要る）
npm run test:e2e            # 2 人のブラウザでリアルタイム（supabase start と seed が要る）
```

初回の E2E の前に `npx playwright install chromium` が要る。

### standalone で動かす（デプロイナウと同じ形）

```powershell
npm run build
npm run standalone:copy     # public と .next/static をコピー
node .next/standalone/server.js
```

## フォルダ

| 場所 | 中身 |
|---|---|
| `app/` | 画面と Route Handler（`app/api/...`） |
| `components/` | 画面の部品 |
| `lib/supabase/` | Supabase クライアント（ブラウザ・サーバー・proxy・admin） |
| `lib/types/database.ts` | DB の型 |
| `lib/ai/` | AI の共通の入口（Gemini / Claude の切り替え・上限） |
| `supabase/migrations/` | スキーマ・RLS・トリガー・RPC |
| `supabase/tests/database/` | DB のテスト |
| `scripts/` | 見本のデータ、standalone のコピー |
| `tests/` | 単体テスト・画面の通し |
| `docs/` | 決めたこと（`decisions.md`）・公開の手順（`deploy.md`）・設計の資料（`product/`・`architecture/`） |
| `findings/` | 使う人の困りごとの調べ（Web の調べと仮説） |
| `video/` | デモ動画を作る仕組み（Remotion）。BGM の曲と書き出した動画は入れていない |

## 作り方について

このアプリは、ヒアリングと要件を人が書き、作るのは AI のコーディングエージェント（Claude Code）のチームに任せる、という作り方で作りました。進め方・レビューの回し方・テストの考え方は [docs/how-we-built.md](docs/how-we-built.md) にまとめています。

開発中の作業の記録（日誌・報告など）は、このリポジトリには入れていません。

## ライセンス

[MIT](LICENSE)。ただし、ほかの人が作ったものは、それぞれの許諾に従います（[docs/third-party.md](docs/third-party.md)）。
