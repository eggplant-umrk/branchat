# 007 並べた AI セッションの全体を、人が把握し続けられない

- **困りごと**：エージェントを 2〜5 個並べると、それぞれの状況確認・切り替え・差分のレビュー・マージに文脈切り替えの負担がかかり、1 つで使うより疲れる。どのセッションが何をしていて、過去のメモや決定とどうつながるかが見えない。
- **誰が**：Claude Code・Codex・Cursor などを並列で使う開発者（持ち主と同じ働き方）
- **どの場面で**：作業中ずっと。特に途中で 1 つのセッションを覗いたあと、元の作業に戻るとき
- **出典**
  - HN「Show HN: Shard」（4 つの並行セッションで人が方向を見失わないことが課題）https://news.ycombinator.com/item?id=47442175
  - HN「Vibe engineering」のコメント（2 つ並べると常に全力で集中していないといけない）https://news.ycombinator.com/item?id=45516011
  - 同スレッドの別コメント（疲れの原因は起動の手間、レビューの手間、覗いたあとの文脈の読み込み直し）https://news.ycombinator.com/item?id=45519549
  - HN「The Mythical Man-Month in the Age of AI」のコメント（自分の役割をディレクターに変え、入力が要るときだけ出す画面にしたら、全部を頭に置かなくてよくなった）https://news.ycombinator.com/item?id=50265993
  - Towards Data Science（特定のエージェントの文脈を拾い直すのが難しいので、要約を出させる）https://towardsdatascience.com/how-to-effectively-run-many-claude-code-sessions-in-parallel/
- **引用（1 か所）**：「the human staying oriented across 4 concurrent sessions」（HN 47442175）
- **どれくらい多く見かけたか**：**中くらい、ここ 1 年で増えている**。HN で同じ趣旨のコメントが 2025〜2026 年に繰り返し出る。並列管理の道具（worktree、エージェント一覧）は各社が出し始めたが、「決定・メモ・作業をまとめる層」はまだ弱い、という評価が複数。
