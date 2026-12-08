# ほかの人が作ったもの

このリポジトリのコードは MIT（`LICENSE`）ですが、次のものはそれぞれの作り手の許諾に従います。

| もの | 場所 | 作り手・許諾 |
|---|---|---|
| 構成図を作る道具（stack-diagram） | `.claude/skills/stack-diagram/` | caru-ini、MIT（同じフォルダの `LICENSE`） |
| フォント Geist | `.claude/skills/stack-diagram/assets/fonts/Geist.woff2`、`docs/architecture/stack-diagram.html` に埋め込み | Vercel、SIL Open Font License 1.1（`OFL-Geist.txt`） |
| フォント JetBrains Mono | `.claude/skills/stack-diagram/assets/fonts/JetBrainsMono.woff2`、`docs/architecture/stack-diagram.html` に埋め込み | JetBrains、SIL Open Font License 1.1（`OFL-JetBrainsMono.txt`） |
| 構成図の中のサービスのロゴ | `docs/architecture/stack-diagram.html`・`stack-diagram.png`・`stack-diagram-dark.png`・`StackDiagram.tsx` | 各社の商標。使っているサービスを示すためだけに使っている（devicon・svgl などのアイコン集から） |
| npm のパッケージ | `package.json`・`package-lock.json`（中身は入れていない） | それぞれのパッケージの許諾 |

## 入れていないもの

- **デモ動画の BGM**（YouTube オーディオ ライブラリの曲）：配らない。`video/public/bgm/` は git に入れない設定
- **書き出したデモ動画・録画の素材**（mp4・webm）：入れていない
- **デモ動画の声・音の入ったファイル**（`video/public/voice/` の wav など）：入れていない。動画は README の YouTube のリンクで見られる。声は `video/narration/make-voice.mjs` で手元に作り直せる（Gemini の音声合成。API のキーが要る）
