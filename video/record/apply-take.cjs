// 録画の結果（public/rec/demo-take-<日時>.json）から、本編の録画の設定（src/recordings.take.json）を書く。
//
// 使い方（video/ で）：
//   node record/apply-take.cjs                     … いちばん新しい録画を使う
//   node record/apply-take.cjs demo-take-XXXX.json … 録画を名前で選ぶ
//
// 録画の時刻は、ページを作った時点（録画の 0 秒）から数えた秒。録画のどこを使うか（11/29 夜：営業 → PM の流れ）：
//   下書き   … 下書きのボタンを押す 2.2 秒前 〜 営業が「確かめてもらう」を押して 1 秒あと。下書きの画面（main）へ寄る
//   切り替え … その続き 〜 PM に切り替わって 0.8 秒あと。ヘッダーの「視点：営業｜PM」と表示名へ寄る
//   反映     … その続き 〜 プロジェクトの画面に移る 0.3 秒前。「反映する」を押すところ
//   記録     … 変わった記録の画面が出たところ 〜 おわり。いちばん上の 1 件へ寄る
// 場面の枠より短ければ、少しだけ遅くし（0.85 倍まで）、残りは最後の画面で止める。長ければ速くする。
const fs = require("node:fs");
const path = require("node:path");

const REC_DIR = path.join(__dirname, "..", "public", "rec");
const OUT = path.join(__dirname, "..", "src", "recordings.take.json");
const FPS = 30;
const VIEW = { width: 1640, height: 756 };
// 枠が出ている長さ（秒）。src/v2/scenes.tsx の V2_DURATION と frameFrom から
const SLOT = { draft: (450 - 64) / FPS, switch: 180 / FPS, confirm: (210 - 56) / FPS, history: 270 / FPS };

const arg = process.argv[2];
const jsonName =
  arg ||
  fs
    .readdirSync(REC_DIR)
    .filter((f) => /^demo-take-.*\.json$/.test(f))
    .sort()
    .pop();
if (!jsonName) {
  console.error("録画が見つかりません。先に npm run record を動かしてください。");
  process.exit(1);
}
const take = JSON.parse(fs.readFileSync(path.join(REC_DIR, jsonName), "utf8"));
const file = `rec/${jsonName.replace(/\.json$/, ".webm")}`;
const at = Object.fromEntries(take.marks.map((m) => [m.key, m]));
for (const k of ["press", "open", "sent", "toSwitch", "switched", "merge", "merged", "history", "end"]) {
  if (!at[k]) {
    console.error(`録画の合図「${k}」がありません。録画が途中で止まった可能性があります。`);
    process.exit(1);
  }
}

const r2 = (n) => Math.round(n * 100) / 100;

/** 見える範囲に切りそろえる（画面の外まで続く部品の位置が返ることがあるため） */
const clip = (b) => {
  if (!b) return null;
  const x = Math.max(0, b.x);
  const y = Math.max(0, b.y);
  const w = Math.min(VIEW.width, b.x + b.w) - x;
  const h = Math.min(VIEW.height, b.y + b.h) - y;
  return w > 20 && h > 20 ? { x, y, w, h } : null;
};

/** 小さな部品の周りを広げる（中心はそのまま、最低 minW×minH に） */
const around = (b, minW, minH) => {
  if (!b) return null;
  const w = Math.max(b.w, minW);
  const h = Math.max(b.h, minH);
  return clip({ x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - h / 2, w, h });
};

/** 録画の start〜end を、長さ slot 秒の枠に合わせる */
const fit = (start, end, slot) => {
  const seg = Math.max(0.5, end - start);
  const rate = Math.min(3, Math.max(0.85, seg / slot));
  return { startFromSec: r2(start), endAtSec: r2(end), playbackRate: r2(rate) };
};

/** 録画の時刻 sec が、枠の中の何フレーム目か */
const frameOf = (sec, f) => Math.max(0, Math.round(((sec - f.startFromSec) / f.playbackRate) * FPS));

const slotFrames = (slot) => Math.round(slot * FPS);

/** 寄り始め・寄り終わり（必ず from < to、枠の中に収める） */
const focusAt = (from, slot) => {
  const last = slotFrames(slot) - 2;
  const f = Math.min(Math.max(0, from), last - 30);
  return { focusFrom: f, focusTo: Math.min(f + 60, last) };
};

// 下書き（営業）
const d = fit(Math.max(0, at.press.sec - 2.2), at.sent.sec + 1, SLOT.draft);
const draft = { file, ...d, focus: clip(at.open.box), ...focusAt(frameOf(at.open.sec + 0.3, d), SLOT.draft) };

// 切り替え（営業 → PM）：頭からヘッダーに寄って、切り替わるところを見せる
const w = fit(at.sent.sec + 1, at.switched.sec + 0.8, SLOT.switch);
const switchTake = { file, ...w, focus: around(clip(at.toSwitch.box || at.switched.box), 760, 300), focusFrom: 0, focusTo: 24 };

// 反映（PM）
const c = fit(at.switched.sec + 0.8, at.merged.sec - 0.3, SLOT.confirm);
const confirm = {
  file,
  ...c,
  focus: around(clip(at.merge.box), 900, 420),
  ...focusAt(frameOf((at.toMerge ? at.toMerge.sec : at.merge.sec - 1) - 0.2, c), SLOT.confirm),
};

// 変わった記録
const h = fit(at.history.sec - 0.2, at.end.sec, SLOT.history);
const history = { file, ...h, focus: around(clip(at.history.box), 1000, 420), ...focusAt(frameOf(at.history.sec + 0.3, h), SLOT.history) };

fs.writeFileSync(OUT, JSON.stringify({ draft, switch: switchTake, confirm, history, list: null }, null, 2) + "\n");
console.log(`書きました：${path.relative(process.cwd(), OUT)}（録画：${file}）`);
for (const [name, s] of Object.entries({ draft, switch: switchTake, confirm, history })) {
  console.log(`  ${name}：${s.startFromSec}〜${s.endAtSec} 秒、速さ ${s.playbackRate}、寄る ${s.focus ? `${s.focusFrom}〜${s.focusTo} フレーム` : "なし"}`);
}
if (d.playbackRate > 1.6) console.log(`注意：場面 3 を ${d.playbackRate} 倍の速さにしています。Gemini の待ち時間が長かったためです。`);
