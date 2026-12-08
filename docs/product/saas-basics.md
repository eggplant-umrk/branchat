# 業務向けの SaaS に普通あるもの（機能ではない部分）

調べた日：2026-11-28（担当 S2）。出典は Web で読んだもの。中身は自分の言葉でまとめた。
「今」は 2026-11-28 時点の branchat の状態。「作る」はこの作業で作ったもの、「あとで」は別の担当・リーダーの判断に回すもの。

| 項目 | なぜ要るか | 出典 | branchat の今 | どうするか |
|---|---|---|---|---|
| ロゴ | 誰のサービスかを一目で分からせる。ヘッダー・OGP・アイコンの元になる | 各種の公開前のチェックリスト（[supastarter](https://supastarter.dev/blog/saas-launch-checklist-2026)） | 文字の「branchat」だけ | **あとで**（ロゴは別に決める） |
| ファビコン | タブやブックマークで見分けるため。アプリのアイコンとは別もの | [MDN：アプリのアイコン](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/How_to/Define_app_icons) | `app/favicon.ico` は Next.js の初期のまま | **あとで**（ロゴと一緒に。public/ には今回触らない） |
| アプリのアイコン（manifest） | ホーム画面に置いたときの見た目。ファビコンと別に用意する | [MDN：Web アプリマニフェスト](https://developer.mozilla.org/ja/docs/Web/Manifest) | 無い | **見送る**（スマホに入れて使う想定がまだ無い） |
| OGP（共有したときのタイトル・説明・画像） | SNS やチャットに URL を貼ったときの見え方を決める。無いと相手側が勝手に推測する | [The Open Graph protocol](https://ogp.me/)、[Facebook の共有の資料](https://developers.facebook.com/documentation/sharing/webmasters.md) | title と description だけ。og:image は無い | **あとで**（応募の URL を共有する前に。画像はロゴのあと。画像の URL は絶対パスにする） |
| 利用規約 | 何をしてよいか・責任の範囲・止めることがあることを、使う人と約束する | [SaaS の法務のチェックリスト（DEV）](https://dev.to/ariauser13/the-saas-legal-checklist-nobody-gave-me-before-my-first-paying-customer-1k22) | 無かった | **作る**（`/terms`） |
| プライバシーポリシー | 個人の情報の利用目的は、本人に知らせるか公表する決まり（個人情報保護法）。公表の場としてポリシーを置くのが普通 | [個人情報保護委員会：通則編ガイドライン](https://www.ppc.go.jp/personalinfo/legal/guidelines_tsusoku/)、[同 Q&A](https://www.ppc.go.jp/personalinfo/faq/APPI_QA/) | 無かった | **作る**（`/privacy`） |
| 運営者の表示・問い合わせ先 | 困ったとき・消してほしいときの窓口。ポリシーにも窓口が要る | 同上 | 無かった | **作る**（`/contact` は仮。中身はリーダーが差し替え） |
| 特定商取引法の表記 | 通信販売（お金を取る売り買い）をするなら、事業者名・価格などの表示が要る | [日本郵便の解説](https://www.post.japanpost.jp/bizpost/column/sales_promotion12/commerce-law/) | 無い | **見送る**（無料で、お金を取らないため。有料にするときに決め直す） |
| フッター | 規約・ポリシー・問い合わせへのリンクを毎ページ同じ場所に置く | [SaaS の法務のチェックリスト（DEV）](https://dev.to/ariauser13/the-saas-legal-checklist-nobody-gave-me-before-my-first-paying-customer-1k22) | 無かった | **作る**（`components/site/Footer.tsx`） |
| ヘルプ・よくある質問 | 使い方で迷ったときに自分で解決できるように | [supastarter](https://supastarter.dev/blog/saas-launch-checklist-2026) | 無い（別の担当がチュートリアルを作っている） | **あとで**（チュートリアルのあとで足りない所を見る） |
| 日本語の 404 | 英語の既定の画面だと迷う。戻り道を出す | [DEV：Web アプリ公開前の 47 項目](https://dev.to/david_friedman_c2808375c1/web-app-launch-checklist-2026-47-things-to-check-before-going-live-1j7c) | ある（`app/not-found.tsx`） | そのまま |
| 日本語の 500（問題が起きたとき） | 落ちたときに真っ白や英語にしない。やり直しの道を出す | 同上 | 無かった | **作る**（`app/error.tsx`・`app/global-error.tsx`） |
| 読み込み中・空の状態 | 何も無いときに次にすることを見せる。真っ白にしない | [DEV：Web アプリ公開前の 47 項目](https://dev.to/david_friedman_c2808375c1/web-app-launch-checklist-2026-47-things-to-check-before-going-live-1j7c) | 各画面に「読み込み中」と「まだ〜ありません」がある | そのまま（各担当の画面で済んでいる） |
| 各ページの title | タブ・履歴・検索で見分ける | [Next.js の資料（metadata）](https://nextjs.org/docs/app/getting-started/metadata-and-og-images) | 全ページ「branchat」 | **作る**（今回の 3 ページ）。ほかの画面は持ち主に頼む |

## メモ
- チェックリストの多くは会社のブログで、細かい数字は確かめていない。法律の判断ではない
- 規約とポリシーは法律の専門家に見てもらっていない（報告に書いた）
