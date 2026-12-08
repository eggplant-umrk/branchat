# 005 決定の理由が残らず、却下した案が蒸し返される

- **困りごと**：結論だけが残り「なぜそうしたか」「何を却下したか」が残らない。その人がいないと設計の意図がわからない（属人化）。理由を知らない人（や AI）が、すでに却下した案をまた提案する。
- **誰が**：設計判断をするエンジニア、途中から入ったメンバー、新しいセッションの AI
- **どの場面で**：数か月後に「なぜこの構成？」と聞かれたとき。新しいセッション・新メンバーに作業を渡すとき
- **出典**
  - Zenn「セッションをまたいで開発を続ける」（却下した案を理由を知らないまま再提案されるのが深刻。引き継ぎ資料に判断理由と却下案を書く）https://zenn.dev/m16_llc/articles/claude-code-session-handover
  - Zenn（ADR 導入の事例、設計の意図が担当者ごとに分かれていた）https://zenn.dev/dress_code/articles/2198a7441aa967
  - ADR の解説（議事録には経緯があっても、特定の判断にたどり着く索引がない）https://www.issoh.co.jp/tech/details/9198/
  - HN「Ask HN: How do you communicate in a remote startup?」のコメント（決定の背後の理屈が失われる）https://news.ycombinator.com/item?id=42195690
  - Notion ブログ（同じ議論の繰り返し、過去の決定の疑い直し。製品会社の記事）https://www.notion.com/blog/how-teams-can-use-ai-meeting-notes-to-make-knowledge-automated-and
- **引用（1 か所）**：「議事録は決定の経緯を含んでいても、特定の判断に後からたどり着く索引が無い」（issoh の ADR 解説）
- **どれくらい多く見かけたか**：**中くらい**。ADR（設計判断の記録）の記事が日本語で多数あり、エンジニアの間では定着した困りごと。AI セッションの引き継ぎ記事では最重要として挙がる。
