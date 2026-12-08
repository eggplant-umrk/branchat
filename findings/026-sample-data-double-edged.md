# 026 見本のデータは「安全に試せる」が、本番の使い始めを遅らせることもある

- **わかったこと**
  - よい面：NN/g は Loggly の空の画面が「見本のデータを入れて安全に試す」道を出していることを良い例として挙げる（→ 020）。LaunchDarkly も試用の口座に、つながった見本を最初から入れている（説明のページで確認。効果の数字は無い）。
  - 悪い面：シフト管理の 7shifts は、見本のデータと作り済みのシフト表が入った「デモモード」を試用から外す実験をした。インタビューで多くの人が自分で作るほうを好み、デモモードを選んだ人は有料への切り替えが遅いことがわかっていたため。結果、有料への切り替えと試用 1 件あたりの売上が 44% 上がり、デモモードを廃止した。人数や期間は書かれていない。
  - 見本を自分のデータと取り違える心配もある（Kompassify の A/B テストの手引き。検索結果の要約で確認）。
- **読み方**：見本は「どんな物か」をわからせるには向くが、そこに長くいると自分の仕事を始めるのが遅れる。見本の中で 1 回だけ体験させ、すぐ自分のプロジェクトへ移れるようにするのがよさそう。
- **根拠の強さ**：弱〜中。見本の良し悪しを数字で比べた公開データは 7shifts の 1 件だけで、それも会社のブログ。
- **出典**
  - NN/g「Designing Empty States in Complex Applications」https://www.nngroup.com/articles/empty-state-interface-design/
  - 7shifts「Product experimentation at 7shifts」https://www.7shifts.com/blog/product-experimentation-at-7shifts/
  - LaunchDarkly「Exploring sample data」https://launchdarkly.com/docs/home/getting-started/sample-data
  - Kompassify「A/B testing onboarding guide」（要約のみ）https://kompassify.com/blog/ab-testing-onboarding-guide
- **引用（1 か所）**：なし
- **branchat への含み**：branchat にはすでにデモ（見本の話し合い）がある。ツアーはデモの中で動かすと、見本を壊す心配なく「押して進む」体験ができる。終わったら「自分のプロジェクトを作る」へつなぐ。
