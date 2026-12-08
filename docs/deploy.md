# 公開の手順書（ロリポップ！デプロイナウ ＋ Supabase のクラウド）

書いた日：2026-11-28。公式の資料を読んで書いた。資料に書いていないことは「**資料に記載なし（要確認）**」と書いた。推測で埋めていない。
キー・パスワードの値はこの文書に書かない。

- アプリ：ロリポップ！デプロイナウの **Free プラン**（月 0 円）
- DB：Supabase のクラウドの **Free プラン**、リージョンは **東京（Northeast Asia (Tokyo)、`ap-northeast-1`）**
- リポジトリ：GitHub の非公開リポジトリ（`gh repo view` で `PRIVATE` を確認済み）、既定のブランチは `main`

---

## 0. 先に知っておくこと（重要）

1. **ロリポップの情報漏えいのお知らせ（2026-11-27 公表）**。対象のサービスに「ロリポップ！デプロイナウ」が含まれる。漏れたのは氏名・メールアドレスなど、一部の初期パスワードや Basic 認証の ID・パスワード。クレジットカードと銀行口座の情報は含まれない、とある。
   - 持ち主がすでにロリポップのアカウントを持っているなら、ユーザー専用ページでパスワードを新しくする。ほかのサービスと同じパスワードなら、そちらも変える
   - ロリポップを名乗るメールのリンクは開かない（会社からパスワードやカード情報を聞くことはない、とある）
   - 出典：https://lolipop.jp/info/news/8279/
2. デプロイナウは **定額で、従量課金はない**（公式の FAQ）。Free プランのままなら請求は来ない。料金が発生するのは **自分で Personal（月 980 円）に切り替えたときだけ**。
3. Supabase は「**Free プランを使っている間は課金されない**」とある（コストの管理の資料）。料金が発生するのは **組織を Pro などに上げたとき**。
4. デプロイナウには **アクセス制限の機能がまだ無い**（公式のトップで「公開予定」）。合言葉で絞るならアプリ側で作る（→ 第 4 章）。

---

## 1. ロリポップ！デプロイナウ

### 1-1. Free プランでできること・制限（公式の「プラン」の資料より）

| 項目 | Free | （参考）Personal 月 980 円 |
|---|---|---|
| 料金 | 0 円。超過の課金なし | 980 円／月 |
| プロジェクト数 | 200 | 500 |
| 月の CPU 実行時間 | **4 時間** | 40 時間 |
| メモリの上限 | **512 MiB** | 1,024 MiB |
| CDN の帯域（月） | 100 GB | 1 TB |
| 1 日のビルド数 | 100 | 1,000 |
| デプロイの大きさ（CLI・アップロード） | 100 MB（展開後 10 GiB） | 500 MB |
| 1 リクエストの最大の実行時間 | **60 秒** | 300 秒 |
| 月のリクエスト数 | 100 万件 | 100 万件 |
| ピーク時の秒間リクエスト数 | **10** | 100 |
| 環境変数 | 使える。合計 **4 KB** まで（本番・プレビューで別々に数える）。1 つの値は 4,000 バイトまで | 同じ |
| 独自ドメイン・HTTPS の自動発行 | 使える | 使える |
| GitHub 連携（push で自動デプロイ、PR ごとのプレビュー） | 使える | 使える |
| 商用利用 | 可 | 可 |
| サーバーの場所 | 国内（東京） | 同じ |

**資料に記載なし（要確認）**
- スリープの有無・条件、しばらく使わないときの初回の遅さ
- **月の CPU 4 時間を使い切ったときにどうなるか**（止まるのか、遅くなるのか）。個人の記事でも「未確認」とされている
- ビルドにかけられる時間の上限
- 実行するときの Node.js の版（CLI を入れる手元には Node.js 22.12.0 以上が要る、とだけある。Next.js 16.4.6 は Node.js 20.9.0 以上が要る）
- 既定の公開 URL の形（個人の記事では `〇〇.lolipop-now.app` の形だった。公式の資料では未確認）
- PR のプレビューを止める設定があるか

**branchchat への当てはまり**
- Realtime（チャットの即時反映）は、ブラウザから Supabase へ直接つなぐ。デプロイナウの CPU 時間は使わない
- AI の呼び出し（`/api/ai/...`）は 1 回 60 秒を超えると切られる。Gemini の flash-lite なら通常は収まる見込み（実測はまだ）
- 公式の Next.js の資料には「`after()` は非対応」とある。branchchat は `after()` を使っていない（`next/server` からの import を検索して確認）

### 1-2. Next.js（standalone）の扱い（公式の Next.js の資料・CLI の資料より）

- **`next.config` に `output: 'standalone'` が必須**。無いとデプロイが失敗する。branchchat は設定済み（外さない）
- 対応するパッケージの管理は **npm だけ**（pnpm・yarn は不可）。branchchat は npm
- フレームワークに `next` を選ぶと、既定の設定は次のとおり
  - インストールの命令：`npm ci --ignore-scripts`
  - ビルドの命令：`npm run build`
  - 出力の場所：`.next/standalone`
- 手元の `.next` はアップロードされない。**インストールとビルドはデプロイナウの側で行う**
- `.env`・`.env.local`・`.env.local.example` など `.env` で始まるファイルは **いつもアップロードから外される**。値はダッシュボードの「環境変数」タブで入れる
- ビルドの命令を変える方法
  - 作るとき：`lolipop project create --build "<命令>"`（`lolipop deploy --name ... --framework next --build "<命令>"` でも可）
  - 作ったあと：`lolipop build-config update --build "<命令>"`
  - オプションは `--framework`・`--install`・`--build`・`--output`・`--root` だけ
- **起動の命令を指定するオプションは無い**（CLI の資料に start の指定が無い）。デプロイナウが `.next/standalone` を起動する
- **PORT・HOSTNAME をデプロイナウがどう渡すかは資料に記載なし**。自分で `PORT` を環境変数に入れない（デプロイナウ側の待ち受けとずれるおそれがある）

**standalone の起動の仕方（Next.js 同梱の資料 `node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/output.md` より）**
- `node .next/standalone/server.js` で起動する
- 待ち受けのポートとホストは環境変数 `PORT`・`HOSTNAME` で決める（例：`PORT=8080 HOSTNAME=0.0.0.0 node server.js`）
- `server.js` は **`public` と `.next/static` を自動ではコピーしない**。`.next/standalone/public` と `.next/standalone/.next/static` に置けば配る。branchchat では `npm run standalone:copy` がこれをする

**要確認：デプロイナウが `public` と `.next/static` を自分でコピーするか**は資料に記載なし。コピーされないと画面の CSS・JavaScript が届かず、画面が崩れる。対策の案：
- 案 1（おすすめ）：ビルドの命令を `npm run build && npm run standalone:copy` にする。デプロイナウがコピーしていても上書きになるだけで害はない
- 案 2：既定のまま一度デプロイし、画面が崩れたら案 1 に変える

### 1-3. 環境変数（公式の「環境変数」の資料より）

- ダッシュボードのプロジェクトの詳細 →「環境変数」タブで入れる。CLI なら `lolipop env create`
- **本番** と **プレビュー**（PR ごと）で別々。プレビューには本番の値は渡らない
- **値を変えたら再デプロイが要る**（次のデプロイまで反映されない）
- 秘密の値は CLI なら `--value-stdin`（値を引数に書かない）と `--sensitive`（伏字で保存。解除できない）を付ける
- **ビルドのときに環境変数が読めるか**：資料に明記はない。ただし CLI の資料の「困ったとき」に「環境変数不足でビルドが失敗する場合は、ダッシュボードの環境変数タブで同じ値を設定」とあり、ビルドでも読まれると読める（**要確認**。最初のデプロイで確かめる）

### 1-4. GitHub の非公開リポジトリとのつなぎ方（公式の「GitHub 連携」の資料より）

- CLI からは設定できない。**ダッシュボードで操作**する
- 「新規作成」→ GitHub と接続 → GitHub の画面で GitHub App を入れて、使うリポジトリを許可する
  - 許可の範囲は「All repositories」か「**Only select repositories**」。**branchchat だけを選ぶ**（おすすめ）
  - 非公開リポジトリ専用の説明は無い。許可したリポジトリが一覧に出る仕組み
- **フレームワークは自動では判別されない**。`next` を手で選ぶ
- デプロイするブランチを選ぶ（`main`）。そのブランチへの push で自動デプロイ。設定タブで自動デプロイの停止・再開ができる
- PR を作るとプレビューの URL が PR にコメントされる
- GitHub アカウントの認可は約 8 時間で切れるが、つないだリポジトリの自動デプロイは続く
- 接続の解除は設定タブ。GitHub App は GitHub 側に残るので、要らなければ GitHub の設定から外す

**branchchat での注意**
- GitHub 連携にすると、**`main` への push がそのまま公開される**。公開してよい状態のときだけ `main` に入れる
- PR のプレビューには「プレビュー」の環境変数だけが渡る。何も入れなければ、プレビューは「接続先が設定されていません」の画面になる（害はないが、使えない）。プレビューにも本番の Supabase の値を入れると、プレビューから本番の DB を触れるので **入れない**（おすすめ）

### 1-5. CLI で出す方法（GitHub 連携の代わり）

- `npm i -g lolipop` → `lolipop login`（ブラウザが開き、ロリポップのアカウントで認証）→ アプリのフォルダで `lolipop deploy`
- git 管理下では、git が追っているファイルと、`.gitignore` に無いファイルがアップロードされる。`node_modules`・`.next`・`.git`・`.env*` は除外
- `lolipop project link <id>` でフォルダと紐づけると、次から `lolipop deploy` だけでよい（`.lolipop/project.json` ができる）
- 状況：`lolipop project show`、ビルドの記録：`lolipop project logs --latest`

### 1-6. Free プラン以外を選ばないための注意

- **Personal には「登録後いつでも切り替えられる」**とある。プランの切り替えの画面は開かない・押さない
- 支払い情報を求められたら、そこで止める（Free プランで支払い情報が要るかは **資料に記載なし（要確認）**。要るなら持ち主が判断）
- 「Enterprise」「導入相談」は見積もり・請求書払いの窓口。押さない
- ダッシュボードで今のプランが **Free** と出ているかを、作ったあとに見る

### 1-7. 版の印（`/api/health` の `version`）と、公開版の入れ替わりの待ち方（2026-11-30）

- `/api/health` は `{"ok":true,"time":"…","version":"2e7d235"}` を返す。`version` は commit の短い番号（英数字 7〜12 文字）か、ソースの中身の印（`src-` ＋ 16 進 7 文字）か、どちらも取れなければ `"unknown"`。ほかの値（環境変数・ブランチ名・作者など）は返さない
- 番号は **ビルドのとき**に `next.config.ts` が決めて埋め込む（実行のときに git は呼ばない）。順に試す：① `git rev-parse --short HEAD`（このフォルダーが git の一番上のときだけ） ② 環境変数 `GITHUB_SHA`・`COMMIT_SHA`・`SOURCE_VERSION`・`GIT_COMMIT`・`GIT_COMMIT_SHA`（16 進なら頭の 7 文字） ③ ソースの中身の印 ④ `"unknown"`。形の検査は `lib/health.ts`
- ソースの中身の印（`scripts/source-version.ts`）：`app/`・`components/`・`lib/`・`proxy.ts`・`package.json`・`package-lock.json`・`next.config.ts` のうち、決まった拡張子（.ts・.tsx・.js・.mjs・.css・.json・.svg・.png・.ico・.txt）のファイルを、パスの順に並べ、`\r` を取り除いてから sha256 にかけた頭の 7 文字。「.」で始まる名前（`.env*`・`.next` など）と `node_modules` は入れない。ビルドのときはフォルダーを歩いて集め、手元の `wait:deploy` は待つ番号の commit の中身（`git ls-tree`・`git cat-file`）から同じ印を作って比べる
- 手元で git を使わない形を試すときは `BUILD_VERSION_NO_GIT=1` を付けてビルドする
- `"unknown"` でも `ok` は今までどおり DB だけで決まる
- **デプロイナウで番号が取れるかは資料に記載なし（要確認）**（2026-11-30 に読んだ）
  - 「デプロイに含まれるファイル」：`.git` ディレクトリは **どの階層でも常に除外**（CLI・アップロード）。GitHub 連携のビルドに `.git` があるかは書いていない
  - 「GitHub 連携」：ソースは GitHub App を通じて取得する、とだけある（clone か圧縮ファイルかは書いていない）
  - 「環境変数」「Next.js」：自動で渡る環境変数（commit の番号など）の記載は無い
  - なので **デプロイナウでは ③ ソースの中身の印（`src-…`）になる見込みが高い**。それも `"unknown"` になったら、①デプロイナウに問い合わせて番号の渡し方を聞く ②GitHub Actions で番号を書いたファイルを作って push する、などをリーダーが決める（当て推量の「何分待つ」には戻らない）
  - 中身の印は、対象のファイルが変わらない commit（docs だけの変更など）では前と同じ印になる。そのときは公開版が入れ替わる前でも `wait:deploy` が「一致」で終わるが、動くものは同じなので害はない
- 公開後の確かめは `npm run test:prod:after-deploy`（＝ `npm run wait:deploy` のあと `npm run test:prod`）
  - `wait:deploy`（`tsx scripts/wait-deploy.ts`）は `/api/health` の `version` が待つ番号と同じ（`src-…` なら待つ番号の中身の印と同じ）になったら終わる。待つ番号は引数（`npm run wait:deploy -- 2e7d235`）→ 環境変数 `EXPECT_VERSION` → `git rev-parse --short origin/main` の順。**先に `git fetch` しておく**
  - 上限 20 分（`WAIT_DEPLOY_TIMEOUT_MIN` で変えられる）で失敗。`version` が `"unknown"` なら、すぐに「版の印が取れない」と出して失敗する
  - `version` がまだ無い＝版の印を足す前の古い版が動いている、として待ち続ける
  - `test:prod` は版の印を表示し、「版の印が取れている」も確かめる

---

## 2. Supabase のクラウド

### 2-1. Free プランの制限（公式の料金の資料より）

| 項目 | Free の上限 |
|---|---|
| アクティブなプロジェクト | **2 つまで**（Owner・管理者である組織すべての合計。止まっているプロジェクトは数えない） |
| DB の大きさ | プロジェクトごとに 500 MB |
| Egress（外へ出る通信） | 5 GB（キャッシュ分も 5 GB） |
| 月のアクティブなユーザー | 5 万 |
| Realtime の同時接続（ピーク） | **200** |
| Realtime のメッセージ | 月 200 万件 |
| ストレージ | 1 GB |
| ログの保存 | 1 日 |

- **止まる条件**：「1 週間使われないと一時停止する」。止まったプロジェクトは、ダッシュボードの Projects の画面から 1 クリックで戻せる。戻せる期限は資料の中で「1 年」と「残り 90 日」の表示が混ざっていて食い違う（**要確認**）
- **使いすぎ**：Free では課金されない。上限を超えたときに何が止まるかは資料に明記なし。続けて超えると Fair Use の方針で制限されることがある
- 1 つの組織の中で Free と有料のプランは混ぜられない（プランは組織ごと）

**branchchat での注意**
- 発表やなりきりの前日までに、ダッシュボードでプロジェクトが動いているか（止まっていないか）を見る
- 2 つまでなので、ほかに Free のプロジェクトを持っていたら数を確かめる

### 2-2. 東京のリージョンの選び方（公式の「リージョン」の資料より）

- プロジェクトを作る画面で、地域単位の「一般のリージョン（Americas・Europe・APAC など）」ではなく、**「特定のリージョン」から Northeast Asia (Tokyo)（`ap-northeast-1`）を選ぶ**。一般のリージョンの APAC を選ぶと東京になるとは限らない
- **リージョンはあとから変えられない**（変えるには作り直して移す）

### 2-3. 作ったあとに要る値の場所（公式の「API キー」の資料より）

| 値 | 場所 | 入れる先 |
|---|---|---|
| Project URL（`https://<ref>.supabase.co`） | プロジェクトのトップの「Connect」 | `NEXT_PUBLIC_SUPABASE_URL` |
| publishable キー（`sb_publishable_...`） | Settings → API Keys（または Connect） | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` |
| secret キー（`sb_secret_...`） | Settings → API Keys | **本番のアプリには入れない**（下の注意） |
| DB のパスワード | プロジェクトを作るときに持ち主が決める | `supabase link`・`db push` のときだけ |
| project ref | Project URL の `<ref>` の部分 | `supabase link` のとき |

- 以前の「Settings → API」のページは無くなった。従来の anon キー・service_role キーも当面使えるが、2027 年初めに廃止の予定
- **secret キーは RLS を通らない**。ブラウザ・GitHub・チャット・メール・ログに出さない。`NEXT_PUBLIC_` を付けない
- **branchchat の本番は secret キーを使わない**。コードを検索したところ、`SUPABASE_SERVICE_ROLE_KEY` を読む `lib/supabase/admin.ts` の `createAdminClient()` はどこからも呼ばれていない（使うのはローカルのシードだけ）。だから **デプロイナウには入れない**（漏れたときの被害を無くすため）

### 2-4. migrations の流し方（20 本、`supabase/migrations/`）

#### 方法 A（おすすめ）：Supabase の CLI で `link` と `db push`

公式の「データベースの migrations」と CLI の資料より。リポジトリの `devDependencies` に `supabase`（v3）が入っているので `npx supabase` で使える。

1. `npx supabase login`（ブラウザで持ち主が Supabase にログインし、アクセストークンを発行する）
2. `npx supabase link <project ref>`（DB のパスワードを聞かれる。入力は持ち主）
3. `npx supabase db push --remote --dry-run`（流れる予定の migrations の一覧を見るだけ。DB は変わらない）
4. 一覧が 20 本で、順番が `20261128000001` から `20261128000020` までなら、`npx supabase db push --remote`（本番の DB には実行前に確認が出る。既定は「No」）
5. `npx supabase migration list --remote` で 20 本がそろっているかを見る

- **`--include-seed` は付けない**（シードはローカル専用。`npm run seed` も 127.0.0.1 以外には流れないようにしてある）
- `--linked`・`--db-url` は v3 では動くが非推奨。`--remote` を使う
- よい点：Supabase 側に「どこまで流したか」の記録が残る。次に migrations を足したときも `db push` だけで済む
- 注意：本番の DB を SQL エディタや Table Editor で直接変えると、記録とずれて `db push` が失敗する。`db push` を流すのは 1 人だけ

#### 方法 B：SQL エディタに順に貼る

1. ダッシュボードの SQL Editor を開く
2. `20261128000001_schema.sql` から `20261128000020_demo_guards.sql` まで、**ファイル名の番号の順に 1 本ずつ** 中身を貼って実行する。1 本でもエラーが出たら、そこで止める
- よい点：CLI もログインも要らない
- 悪い点：**「どこまで流したか」の記録が残らない**。あとで方法 A に切り替えると、全部をもう一度流そうとして失敗する（`supabase migration repair` で記録だけ直す手間がかかる）。17 回の貼り付けで、抜けや順番違いが起きやすい

**おすすめは方法 A**。理由：記録が残る、`--dry-run` で先に確かめられる、貼り間違いが起きない。

#### Realtime
- `messages` を Realtime で配る設定（`alter publication supabase_realtime add table public.messages;`）は `20261128000003_rls_realtime.sql` に入っている。migrations を流せば入る。ダッシュボードで別に操作は要らない
- 確かめ方：Database → Publications の `supabase_realtime` に `messages` があるか

### 2-5. Auth の設定

公式の「リダイレクト URL」「全般の設定」「SMTP」の資料より。

1. **サイトの URL**：Authentication → URL Configuration の Site URL を、デプロイナウの公開 URL（`https://...`）にする。初期値は `http://localhost:3000` のまま残っているので必ず変える
2. **リダイレクト URL**：同じ画面の Redirect URLs に公開 URL を入れる。本番ではワイルドカード `**` を使わず、正確な URL にする
   - branchchat は今、メールとパスワードのログインだけで、`redirectTo` を使っていない。Site URL が合っていれば足りる
3. **新規登録は「切らない」**（2026-11-28 に変えた）：「Allow new users to sign up」を切ると、**匿名ログイン（「デモで入る」）も断られる**。代わりに次の 3 つをする
   - **匿名ログインを入れる**：Authentication → Sign In / Providers の「Allow anonymous sign-ins」を入れる
   - **新規登録の hook をつなぐ**：Authentication → Hooks →「Before User Created」を入れ、種類は Postgres の関数、スキーマ `public`、関数 `hook_before_user_created` を選ぶ（migration 0020 で作られる）。これで「匿名」と「許可した人の一覧のメール」以外の新規登録は 403 と日本語の言葉で断られる
   - **本番で使う人のメールを一覧に入れる**（持ち主が SQL Editor で。メールは小文字で）：
     ```sql
     insert into public.signup_allowlist (email, note) values ('（持ち主のメール）', '本番の利用者');
     ```
   - ローカルの Supabase（Docker）では `supabase/config.jsonc` の `auth.hook.before_user_created` で同じことをしている。2026-11-28 に、匿名ログインは通る・一覧に無いメールは 403・一覧のメールは通る、を確かめた
4. **メールの確認（Confirm email）**：メールのプロバイダーの設定の中にある
   - **大事な制限**：Supabase の組み込みのメール送信は **1 時間に 2 通** で、**組織のメンバーのアドレスにしか送れない**（ほかの宛先は「Email address not authorized.」で失敗）。本番でメールの確認を使うなら独自の SMTP の設定が要る
   - だから **「持ち主がダッシュボードでユーザーを作る」がおすすめ**。メールを送らずに済む（ダッシュボードで作る分は hook を通らない場合もあるが、一覧にも入れておけば確実）
5. **ユーザーの作り方**：Authentication → Users の「Add user」→「Create new user」で、メールアドレスとパスワードを入れ、自動で確認済みにする欄にチェックを入れる
   - この画面の名前は **公式の資料では確認できなかった**（ほかの人の README での記述）。実際の画面で確かめる
   - 表示名は、メールアドレスの `@` より前になる（`handle_new_user` のトリガーがそうする）
   - branchchat にはパスワードを変える画面が無い。最初のパスワードを本人に安全に伝える方法を決めておく
   - プロジェクトへのメンバー追加は、今までどおりアプリの画面から（RPC `add_member_by_email`）。相手のアカウントが先にある必要がある

**確かめずみ**（2026-11-28、ローカルの Supabase（Docker））：一覧に無いメールで新規登録すると 403 と「新しいアカウントは作れません。「デモで入る」から試してください。」が返る。

---

## 3. 環境変数の一覧（値は書かない）

### 3-1. デプロイナウの「本番」に入れるもの

| 名前 | 要るとき | 秘密か | メモ |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | **ビルドのとき**（と実行のとき） | いいえ（公開してよい） | `NEXT_PUBLIC_` は **ビルドのときに JavaScript に埋め込まれる**。入れずにビルドすると空のまま固まる。変えたら再デプロイ |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | **ビルドのとき**（と実行のとき） | いいえ（RLS の範囲だけ） | 同上 |
| `ANTHROPIC_API_KEY` | 実行のとき | **はい**（`--sensitive`） | **公開用の専用キー**（持ち主が作る。手元の `.env.local` のキーとは別）。ハッカソンのあとで取り消す（第 8 章） |
| `AI_PROVIDER` | 実行のとき | いいえ | `claude`（2026-11-28 の方針の変更で Claude が主） |
| `CLAUDE_MODEL` | 実行のとき | いいえ | 空でよい（既定は `claude-haiku-5-5`） |
| `AI_DAILY_COST_LIMIT_USD` | 実行のとき | いいえ | **`5`**（1 日 5 ドル相当 → 月 150 ドル以内で、月のクレジット約 166 ドルに収まる。`docs/cost_estimate.md`） |
| `AI_DAILY_LIMIT` | 実行のとき | いいえ | 1 人 1 日の回数。空なら 30 |
| `AI_DEMO_DAILY_LIMIT` | 実行のとき | いいえ | デモ（匿名）の人の 1 日の回数。`5` |
| `AI_FALLBACK` | 実行のとき | いいえ | `false` |
| `AGENT_DAILY_LIMIT` | 実行のとき | いいえ | **`0`**（公開版では AI セッションの口を閉じる） |
| `GEMINI_API_KEY` | （予備）実行のとき | **はい** | Claude のクレジットが尽きたときだけ。請求先を設定していない Google のプロジェクトのキー。切り替えは README の「Gemini の無料枠に切り替える」 |

- `NEXT_PUBLIC_` の説明の出典：Next.js 同梱の資料 `node_modules/next/dist/docs/01-app/02-guides/environment-variables.md` の「Bundling Environment Variables for the Browser」（ビルドのときにバンドルへ値を埋め込む）
- 合計 4 KB の上限には十分おさまる見込み

### 3-2. 入れてはいけないもの

| 名前 | 理由 |
|---|---|
| 手元の `.env.local` の `ANTHROPIC_API_KEY` | ロリポップの漏えいへの対策として、公開用は専用のキーにする（漏れても手元の開発に響かず、それだけ取り消せる） |
| `AI_FALLBACK=true` | 自動の切り替えはしない（決めたこと） |
| `SUPABASE_SERVICE_ROLE_KEY`（secret キー） | **置かない**（ロリポップの漏えいへの対策。本番のアプリは使っていない（2-3）。RLS を通らない強いキー） |
| `SEED_PASSWORD` | シード専用（ローカルだけ） |
| `PORT`・`HOSTNAME` | デプロイナウ側の決め方が不明。自分で入れるとずれるおそれ |
| 名前に `NEXT_PUBLIC_` を付けた秘密の値 | ブラウザに丸見えになる |

### 3-3. デプロイナウの「プレビュー」

- 何も入れない（おすすめ）。入れると PR のプレビューから本番の DB を触れる

### 3-4. 公開したあとの確かめ

- ログインして `GET /api/ai/health` を開き、`provider` が `claude`、`fallbackToClaude` が false、今日の金額と上限（5 ドル）が出ていることを見る（キーの値は返らない）

---

## 4. 合言葉で限られた人だけが入れるようにする方法（候補と比べ）

**決まった（2026-11-28）：合言葉は作らない**。合言葉で閉じると、コンテストの審査員が入れず「非公開」と見なされるおそれがあるため。代わりに**「デモで入る」**（匿名ログインで、1 人ずつ自分専用のデモのプロジェクト）にし、本番の新規登録は止めたままにする。ロリポップの Basic 認証も使わない。以下は検討の記録として残す。

**Supabase のクラウドで、匿名ログインを有効にする**（Authentication の設定。新規登録（Allow new users to sign up）は止めたまま、匿名ログインだけを有効にする。画面の名前は作るときに確かめる）

| 案 | 中身 | 手間 | よい点 | 気になる点 |
|---|---|---|---|---|
| **1. `proxy.ts` で合言葉の画面＋cookie** | 合言葉の画面を作り、合えば署名つきの cookie を置く。cookie が無ければ合言葉の画面へ回す。合言葉は環境変数（実行のとき） | 小〜中 | 日本語の画面にできる。ログイン画面も見せない。一度入れば覚えている | 画面を 1 つ作る。cookie の署名の作り込みが要る |
| 2. `proxy.ts` で Basic 認証 | ブラウザ標準の ID・パスワードの小窓を出す。合言葉は環境変数 | 最小 | 数十行で済む | 小窓が英語で、非エンジニア（田中さん）に分かりにくい。**`Authorization` の見出しを使うので、AI セッションの口（`/api/agent/...`、`Authorization: Bearer`）とぶつかる** → `/api/agent/` は外す必要がある |
| 3. デプロイナウの機能 | — | — | — | **今は無い**（公式のトップで「アクセス制限：公開予定」）。出たら乗り換えを考える |
| 4. Supabase の新規登録を止めるだけ | 合言葉なし。招待（ダッシュボードで作った人）だけがログインできる | 設定だけ | コードを変えない | URL を知っていればログイン画面は見える |

**どの案でも共通の注意**
- `/api/agent/...` は自分のトークン（Bearer）で守っているので、合言葉の対象から外す
- `proxy.ts` は静的ファイルを通さない設定（`matcher`）になっている。合言葉の画面の CSS・JavaScript は届く
- `proxy.ts` と `lib/supabase/proxy.ts` はリーダーの持ち物
- 合言葉は守りの補助。本当の守りは今までどおり RLS
- 4 は 1 か 2 と一緒に使える（ヒアリングの Q3 の A は「1 か 2 ＋ 4」）

**おすすめ：案 1 ＋ 案 4**。田中さんにも分かる日本語の画面にでき、AI の口ともぶつからない。手間を最小にしたいなら案 4 だけでも、AI の無料枠は守れる（新規登録できないので作り直しで上限を逃げられない）。

---

## 5. 手順（だれがやるか）

### 持ち主がやること（アカウント・パスワード・支払い・外への公開）

1. （ロリポップのアカウントを持っていれば）0 章のお知らせを読み、パスワードを新しくする
2. Supabase にログインし、組織とプロジェクトを作る
   - 組織のプランは **Free**
   - リージョンは「特定のリージョン」の **Northeast Asia (Tokyo)**
   - DB のパスワードを決める（強いもの。パスワードの管理に保存。チャットに貼らない）
3. `npx supabase login` と `npx supabase link <ref>` を手元のターミナルで流す（ブラウザでのログインと DB のパスワードの入力があるため）
4. `npx supabase db push --remote --dry-run` の結果を AI に見せ、20 本でよいか確かめてから `npx supabase db push --remote` を流す
5. Supabase の Auth を設定する（2-5）：匿名ログインを入れる、新規登録の hook（`public.hook_before_user_created`）をつなぐ、自分のメールを `signup_allowlist` に入れる、Users で自分のユーザーを作る。Site URL・Redirect URLs は 7 のあとで URL が決まってから
6. ロリポップ！デプロイナウのアカウントを作る（メールの確認も持ち主）。**Free プランのまま**にする
7. ダッシュボードで「新規作成」→ GitHub と接続 → GitHub App を **branchchat だけ** に許可 → フレームワーク `next`、ブランチ `main` を選ぶ
   - 最初のデプロイの前に環境変数を入れられるなら入れる（入れられなければ、入れたあとに再デプロイ）
   - ビルドの命令を `npm run build && npm run standalone:copy` にする（1-2 の案 1）
8. 「環境変数」タブの「本番」に 3-1 の値を入れる（`ANTHROPIC_API_KEY` は**公開用の専用キー**を秘密として）。3-2 のものは入れない
9. 公開 URL で動作を確かめる（6 章のチェック）

### AI がやれること（外に何も送らない作業）

1. この手順書を最新に保つ（資料が変わったら読み直す）
2. 手元で `npm run build` → `npm run standalone:copy` → `node .next/standalone/server.js` が動くかを確かめる（リーダーの担当）
3. `db push --dry-run` の結果を読んで、20 本・順番が正しいかを判定する
4. 公開する前の確かめ：`.env.local` が git に入っていないか、`NEXT_PUBLIC_` の付いた秘密の値が無いか、`ANTHROPIC_API_KEY` を読む設定が本番で空になるか
5. ビルドが失敗したとき、持ち主が貼ったビルドの記録（`lolipop project logs --latest` の出力。キーが写っていないもの）を読んで原因を探す
6. 合言葉を作ると決まったら、案 1 か 2 を作る（`proxy.ts` はリーダー）
7. 公開したあと、ブラウザで公開 URL を見て、画面の崩れ・ログイン・チャットの即時反映を確かめる（ログインのパスワードの入力は持ち主）

※ デプロイ（`lolipop deploy`・GitHub 連携の設定）、`supabase login`・`link`・`db push` は、開発のときの決まりでも AI に許可しないものに入っている。AI は流さない。

---

## 6. 料金が発生しうる所と、発生させないための確かめ方

| 発生しうる所 | 起きる条件 | 防ぎ方・確かめ方 |
|---|---|---|
| デプロイナウの Personal（月 980 円） | 自分でプランを切り替えたとき | 切り替えの画面を押さない。ダッシュボードでプランが Free かを見る。Free は超過の課金なし |
| デプロイナウの Enterprise | 導入相談・見積もりから申し込んだとき | 押さない |
| Supabase の Pro（月 25 ドル〜）と超過分 | 組織のプランを上げたとき。Pro で Spend cap を切ると使った分だけ請求 | 組織のプランが Free かを見る（Billing の画面）。Free では課金されない |
| Supabase の追加のプロジェクト（Pro で月 10 ドル〜） | 有料の組織でプロジェクトを足したとき | Free の組織のままにする |
| Google の Gemini | キーを作った Google のプロジェクトに請求先（課金）をつないだとき | 請求先を設定していないプロジェクトのキーを使う。Google Cloud の「お支払い」でつながっていないことを見る |
| Anthropic の Claude | `ANTHROPIC_API_KEY` を入れたとき | 入れない。`/api/ai/health` の `claudeMayBeCalled` が false |
| 独自ドメイン | ドメインを買ったとき（デプロイナウの設定は全プランで可、ドメイン代は別） | 使わないなら買わない。既定のサブドメインで足りる |

**使いすぎ（料金ではなく止まる心配）**
- デプロイナウの CPU 月 4 時間・秒間 10 リクエスト・メモリ 512 MiB を超えたときの動きは資料に記載なし。ダッシュボードで使った量が見られるかも **要確認**
- Supabase の Realtime は同時 200 接続。ハッカソンの人数なら足りる
- Gemini の無料枠を使い切ると、画面に日本語で「今日の AI の無料枠を使い切りました」と出る（請求はされない）

---

## 7. 公開したあとのチェック（持ち主と AI で）

1. 公開 URL が `https://` で開ける
2. 画面の CSS が当たっている（崩れていれば 1-2 の `public`・`.next/static` の件）
3. ログインできる。新規登録を止めたなら、新規登録が通らない
4. プロジェクトを作り、2 つのブラウザ（2 人）でブランチのチャットが即時に反映される
5. `/api/ai/health` で `claudeMayBeCalled` が false
6. デプロイナウと Supabase の両方で、プランが Free
7. Supabase の Site URL が公開 URL になっている

---

## 読んだ資料（すべて 2026-11-28 に読んだ）

ロリポップ！デプロイナウ
- 公式トップ（プラン・FAQ）：https://lolipop.jp/deploy-now/
- ドキュメントの入口：https://deploy.lolipop.jp/docs
- プラン：https://deploy.lolipop.jp/docs/plans
- Next.js：https://deploy.lolipop.jp/docs/frameworks/nextjs
- 環境変数：https://deploy.lolipop.jp/docs/configuration/environment-variables
- デプロイに含まれるファイル（2026-11-30 に読んだ）：https://deploy.lolipop.jp/docs/configuration/deployment-files
- デプロイに含まれるファイル：https://deploy.lolipop.jp/docs/configuration/deployment-files
- 独自ドメイン：https://deploy.lolipop.jp/docs/configuration/custom-domains
- CLI リファレンス：https://deploy.lolipop.jp/docs/cli
- CLI でデプロイする：https://deploy.lolipop.jp/docs/quickstart/cli
- GitHub からデプロイする：https://deploy.lolipop.jp/docs/quickstart/github
- プロジェクトと GitHub を接続する：https://deploy.lolipop.jp/docs/integrations/github
- lolipop CLI のスキル：https://deploy.lolipop.jp/skills/lolipop-cli.md
- 情報漏えいのお知らせ：https://lolipop.jp/info/news/8279/
- （読めなかった）よくある質問：https://support.lolipop.jp/hc/ja/sections/52759934289939 は 403 で読めず。ロードマップ https://deploy.lolipop.jp/deploy-now/roadmap/ はログインが要り読めず
- （参考・非公式）公開 URL の形の例：https://note.com/hantani/n/n68e320ef6b43 （2026-07-03）、CPU 上限の挙動は未確認とする記事：https://zenn.dev/atani/articles/lolipop-deploy-now-support-site （2026-08-13）

Supabase
- 料金：https://supabase.com/pricing
- 請求の仕組み：https://supabase.com/docs/guides/platform/billing-on-supabase
- コストの管理（Spend cap）：https://supabase.com/docs/guides/platform/cost-control
- 一時停止と復元：https://supabase.com/docs/guides/platform/upgrading
- リージョン：https://supabase.com/docs/guides/platform/regions
- API キー：https://supabase.com/docs/guides/api/api-keys
- データベースの migrations：https://supabase.com/docs/guides/deployment/database-migrations
- CLI の `db push`・`link`：https://supabase.com/docs/reference/cli/supabase-db-push
- リダイレクト URL：https://supabase.com/docs/guides/auth/redirect-urls
- Auth の全般の設定：https://supabase.com/docs/guides/auth/general-configuration
- SMTP（組み込みのメールの制限）：https://supabase.com/docs/guides/auth/auth-smtp

Next.js（リポジトリに同梱の資料、16.4.6）
- `node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/output.md`（standalone・PORT・HOSTNAME・public と .next/static）
- `node_modules/next/dist/docs/01-app/02-guides/environment-variables.md`（`NEXT_PUBLIC_` はビルドのときに埋め込み）

---

## 8. ハッカソンのあとで、公開用の鍵を取り消す手順

**コンテストの審査が終わるまで（結果発表は 2027 年 1 月中旬）、公開は止めない・消さない**（非公開・削除で応募が無効になりうる）。取り消すのは、審査が終わってから。

1. **Anthropic の公開用の API キー**：Claude Console（https://platform.claude.com）の API Keys で、公開用に作ったキー（名前で見分ける。例「branchchat 公開用」）を Disable（取り消し）する。手元の .env.local のキーは別なので影響しない
2. **デプロイナウの環境変数**：ANTHROPIC_API_KEY を消す（AI だけ使えなくなり、ほかは動く）。公開をやめるなら、プロジェクトごと削除する（審査のあと）
3. **Supabase のクラウド**：Project Settings の API Keys で、publishable キーを入れ替える（Roll）。データを残すならプロジェクトは止める（Pause）、要らなければ削除する
4. **GitHub 連携**：GitHub の Settings → Applications で、デプロイナウのアプリの許可を外す（branchchat だけを許可していれば、そのリポジトリだけ外せばよい）
5. **確かめ**：公開 URL の /api/ai/health が 401 か「AI のキーがありません」になること、Claude Console の使用量がそれ以上増えないこと

## 9. ロリポップの漏えいの続報を見る

- お知らせ（https://lolipop.jp/info/news/8279/ ）に続報（サーバー内のデータへの影響など）が出たら、journal の先頭に書いて持ち主に知らせる
- 見回りのたびに確かめる対象にする（リーダーの見回りの項目）
- 影響がデプロイナウの環境変数に及ぶ場合は、公開用の Anthropic のキーと Supabase の publishable キーを入れ替える（第 8 章の 1・3。公開は止めない）
