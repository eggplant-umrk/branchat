# 001 チャットで決めたことが流れて、あとで見つからない

- **困りごと**：Slack などのチャットで話がまとまっても、結論や TODO がどこにも整理されず、後続のやり取りに埋もれる。あとで必要になったとき、会話をさかのぼって読むしかない。検索も「何を探すかわかっている」前提なので当たり外れがある。
- **誰が**：開発チームのエンジニア、チャンネルの多い会社の社員、大規模プロジェクトの参加者
- **どの場面で**：スレッドで方針が決まった数日〜数週間後に「あれ、どうなったんだっけ」と探すとき。チャンネルが増えて追いきれなくなったとき
- **出典**
  - HN「Tell HN: As a dev, Slack has ruined my life」のコメント（スレッドはピン留めしない限り流れ、決定が忘れられる）https://news.ycombinator.com/item?id=33633516
  - 同スレッドの別コメント（有用な議論が雑談に埋もれる。Wiki への書き出し機能を 2016 年から求めている）https://news.ycombinator.com/item?id=33636759
  - HN「Ask HN: How do you communicate in a remote startup?」（議論が複数の場所に分かれ、決定の理屈が失われる）https://news.ycombinator.com/item?id=42195690
  - Scrapbox「Slack は議論に適さない」（結論や TODO が記録されず放置されやすい）https://scrapbox.io/kanna/Slack_%E3%81%AF%E8%AD%B0%E8%AB%96%E3%81%AB%E9%81%A9%E3%81%95%E3%81%AA%E3%81%84
  - ITreview の Slack レビュー（チャンネルが増えると決定事項が雑談に埋もれる）https://www.itreview.jp/products/slack/reviews/228286
  - Zenn「Slackは連絡、Confluenceは根拠」（Slack は正式な根拠としては弱い）https://zenn.dev/haragames/articles/slack-confluence-large-project
  - Atlassian コミュニティ「Slack is where context goes to die」（題名のみ確認。本文は取得できず）https://community.atlassian.com/forums/Teamwork-Lab-Improving-our-ways/Slack-is-where-context-goes-to-die/td-p/3084304
- **引用（1 か所）**：「Slack で議論した結果は正しく整理されない」（Scrapbox kanna）
- **どれくらい多く見かけたか**：**多い**。日本語・英語の両方で、個人の声（HN・Scrapbox・レビュー）と製品側（Slack 公式ブログ、決定記録アプリの乱立）の両方に出てくる。今回の調査で最も多く見かけた。
- **補足**：対策として「チャットは連絡、決定は別の場所（Wiki・ADR）へ転記」が定番だが、転記そのものが手間で抜ける（→ 010）。
