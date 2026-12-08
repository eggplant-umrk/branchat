# 008 セッション・道具のあいだで文脈を手で運ぶ

- **困りごと**：設計判断の理由は前のセッションの会話の中に閉じこもり、次のセッションや別の道具（Claude と Codex、相談用のチャット）へは手でコピーして渡すしかない。セッション間のメッセージ機能も、渡るのは文 1 通で、会話の履歴は渡らない。道具を行き来するうちに流れを見失って最初からやり直しになる。
- **誰が**：AI セッションを並べる・引き継ぐ開発者
- **どの場面で**：翌日の再開、`/clear` のあと、担当の交代、相談役のチャットへの往復
- **出典**
  - dev.to「5 つの Claude Code エージェントを並列で動かすと何が壊れるか」（判断の理由は前の会話に閉じこもり、手でコピーして渡す）https://dev.to/stravukarl/what-actually-breaks-when-you-run-5-claude-code-agents-in-parallel-1lbd
  - Zenn「セッションをまたいで開発を続ける」（記憶ゼロの部下への引き継ぎ資料を AI に書かせ commit する）https://zenn.dev/m16_llc/articles/claude-code-session-handover
  - Qiita「cross-session messaging で 1 つの文書を複数セッションと並列に編集する」（共通の約束事は分岐時に、途中の決定はメッセージで伝える）https://qiita.com/megmogmog1965/items/503394c2e67881949b95
  - HN「Roundtable MCP」のコメント（複数の AI 道具を行き来して文脈をコピーし直し、流れを失う）https://news.ycombinator.com/item?id=45408245
- **引用（1 か所）**：「losing thread, starting over」（HN 45408245）
- **どれくらい多く見かけたか**：**中くらい**。日本語の Qiita・Zenn・note に「引き継ぎ資料術」「自前 handoff」記事が多数あり、自作で埋めている人が多い。
- **branchchat との関係**：持ち主の仮説8。「ブランチの URL を渡せば文脈ごと運べる」は、出典の困りごとにそのまま当たる。ただし AI セッション側から branchchat を読み書きする口（API・MCP）がないと、結局コピーが残る。
