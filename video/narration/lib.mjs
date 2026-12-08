// ナレーションの道具の共通部分（make-voice.mjs と check-audio.mjs が使う）
// ・場面の長さは src/v2/scenes.tsx の V2_DURATION を読む（数字を二重に持たない）
// ・WAV（16 bit の PCM）の読み書きと、無音での切り分け
// ・声を置く秒の決め方（ここだけで決めて src/voice/segments.json に書く。Remotion はそれを読むだけ）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const NARRATION_DIR = path.dirname(fileURLToPath(import.meta.url));
export const VIDEO_DIR = path.resolve(NARRATION_DIR, "..");
export const FPS = 30;

export const LINES_PATH = path.join(NARRATION_DIR, "lines.json");
// NARRATION_SANDBOX=<フォルダ> のときは、作る物をすべてそのフォルダの中に書く（台本の試験用。本番では使わない）
const SANDBOX = process.env.NARRATION_SANDBOX ? path.resolve(process.env.NARRATION_SANDBOX) : null;
export const RAW_DIR = SANDBOX ? path.join(SANDBOX, "out") : path.join(NARRATION_DIR, "out"); // 1 本の声（作ったまま）。git には入れない
export const RAW_WAV = path.join(RAW_DIR, "voice-full.wav");
export const PUBLIC_DIR = SANDBOX ? path.join(SANDBOX, "public") : path.join(VIDEO_DIR, "public");
export const VOICE_PUBLIC_DIR = path.join(PUBLIC_DIR, "voice"); // 場面ごとに切った声
export const SEGMENTS_JSON = SANDBOX ? path.join(SANDBOX, "segments.json") : path.join(VIDEO_DIR, "src", "voice", "segments.json"); // 置く秒の一覧
export const BGM_FILE = path.join(VIDEO_DIR, "public", "bgm", "frame-dragging.mp3");

/** V2_DURATION（場面の名前 → フレーム数）を書いてある順に読む */
export function readSceneFrames() {
  const src = fs.readFileSync(path.join(VIDEO_DIR, "src", "v2", "scenes.tsx"), "utf8");
  const block = src.match(/export const V2_DURATION = \{([\s\S]*?)\}/);
  if (!block) throw new Error("scenes.tsx に V2_DURATION が見つかりません");
  const scenes = [];
  let start = 0;
  for (const m of block[1].matchAll(/(\w+):\s*(\d+)/g)) {
    const frames = Number(m[2]);
    scenes.push({ scene: m[1], start, frames });
    start += frames;
  }
  return { scenes, total: start };
}

export function readLines() {
  return JSON.parse(fs.readFileSync(LINES_PATH, "utf8"));
}

/** 場面ごとの区切りの印。TTS には <long pause> を 2 つ続けて送り、はっきりした無音にする */
export const SCENE_BREAK = " <long pause> <long pause> ";

/** TTS に送る全文（場面の文を区切りの印でつなぐ） */
export function buildFullText(lines) {
  return lines.map((l) => l.text).join(SCENE_BREAK);
}

// 読み上げの長さの見積もり用の読み（数えるときだけ。送る文は変えない）
const READINGS = [
  ["Gemini", "ジェミニ"],
  ["Google", "グーグル"],
  ["AI", "エーアイ"],
  ["PTA", "ピーティーエー"],
  ["5%", "ごパーセント"],
];

/** 読む文字数のめやす（英字を読みのカナに直し、句読点・かっこ・空白を除いて数える） */
export function readingChars(text) {
  let t = text;
  for (const [a, b] of READINGS) t = t.split(a).join(b);
  return [...t.replace(/[\s、。，．？！?!「」『』・…　]/g, "")].length;
}

// ---- WAV ----

/** WAV を読む（16 bit の PCM だけ）。{ sampleRate, channels, samples: Int16Array } */
export function readWav(buf) {
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("WAV ではありません");
  }
  let off = 12;
  let fmt = null;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4);
    let size = buf.readUInt32LE(off + 4);
    const body = off + 8;
    if (id === "fmt ") {
      fmt = {
        format: buf.readUInt16LE(body),
        channels: buf.readUInt16LE(body + 2),
        sampleRate: buf.readUInt32LE(body + 4),
        bits: buf.readUInt16LE(body + 14),
      };
    } else if (id === "data") {
      if (!fmt) throw new Error("WAV の fmt が data より後ろにあります");
      if (fmt.format !== 1 || fmt.bits !== 16) throw new Error(`16 bit の PCM ではありません（形式 ${fmt.format}・${fmt.bits} bit）`);
      // 流しながら作った WAV は data の長さが 0 や 0xFFFFFFFF のことがあるので、残り全部とみなす
      if (size === 0 || size === 0xffffffff || body + size > buf.length) size = buf.length - body;
      const data = buf.subarray(body, body + size - (size % 2));
      const samples = new Int16Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
      return { sampleRate: fmt.sampleRate, channels: fmt.channels, samples };
    }
    off = body + size + (size % 2);
  }
  throw new Error("WAV に data がありません");
}

/** 16 bit の PCM を WAV にする */
export function writeWav(samples, sampleRate, channels = 1) {
  const dataBytes = samples.length * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * channels * 2, 28);
  buf.writeUInt16LE(channels * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataBytes, 40);
  Buffer.from(samples.buffer, samples.byteOffset, dataBytes).copy(buf, 44);
  return buf;
}

/**
 * 1 本の声を、無音の所で count 個に切る。
 * 10 ミリ秒ごとの音の大きさ（RMS）が threshold 未満を無音とし、minGapSec 以上続く無音のうち
 * 長いほうから count-1 個を区切りに使う（場面の区切りは <long pause> 2 つで、文の中の間より長い）。
 * 切った各部分は、頭と終わりの無音を落として前後に pad 秒だけ残す。
 */
export function splitBySilence(wav, count, { minGapSec = 0.35, threshold = 0.012, padSec = 0.06, cutsSec = null } = {}) {
  if (wav.channels !== 1) throw new Error("モノラルの WAV だけ切り分けられます");
  const { samples, sampleRate } = wav;
  const win = Math.round(sampleRate * 0.01);
  const nWin = Math.floor(samples.length / win);
  const loud = new Array(nWin);
  for (let w = 0; w < nWin; w++) {
    let sum = 0;
    for (let i = w * win; i < (w + 1) * win; i++) sum += samples[i] * samples[i];
    loud[w] = Math.sqrt(sum / win) / 32768 >= threshold;
  }
  const firstLoud = loud.indexOf(true);
  const lastLoud = loud.lastIndexOf(true);
  if (firstLoud < 0) throw new Error("声が入っていません（全部が無音）");

  // 声と声のあいだの無音（頭と終わりの無音は数えない）
  const gaps = [];
  let w = firstLoud;
  while (w <= lastLoud) {
    if (!loud[w]) {
      const s = w;
      while (w <= lastLoud && !loud[w]) w++;
      if ((w - s) * 0.01 >= minGapSec) gaps.push({ s, e: w, len: w - s });
    } else w++;
  }
  if (gaps.length < count - 1) {
    throw new Error(
      `区切りの無音が足りません（${minGapSec} 秒以上の無音が ${gaps.length} か所、必要なのは ${count - 1} か所）。--min-gap を小さくして --split-only でやり直せます`,
    );
  }
  // 切れ目の時刻を指定されたとき（--cuts）は、その時刻に始まる無音で切る。文の途中の間が場面の切れ目より長いときのため
  const cuts = cutsSec
    ? cutsSec.map((t) => {
        const g = gaps.reduce((best, x) => (Math.abs(x.s * 0.01 - t) < Math.abs(best.s * 0.01 - t) ? x : best), gaps[0]);
        if (Math.abs(g.s * 0.01 - t) > 0.15) throw new Error(`${t} 秒の近くに無音がありません`);
        return g;
      }).sort((a, b) => a.s - b.s)
    : [...gaps]
        .sort((a, b) => b.len - a.len)
        .slice(0, count - 1)
        .sort((a, b) => a.s - b.s);
  if (cuts.length !== count - 1) throw new Error(`切れ目は ${count - 1} か所要ります（指定は ${cuts.length} か所）`);
  const shortestCut = Math.min(...cuts.map((c) => c.len)) * 0.01;
  const longestOther = gaps.filter((g) => !cuts.includes(g)).reduce((m, g) => Math.max(m, g.len), 0) * 0.01;

  const bounds = [];
  let from = firstLoud;
  for (const c of cuts) {
    bounds.push([from, c.s]);
    from = c.e;
  }
  bounds.push([from, lastLoud + 1]);

  const pad = Math.round(padSec * sampleRate);
  const parts = bounds.map(([a, b]) => {
    const s = Math.max(0, a * win - pad);
    const e = Math.min(samples.length, b * win + pad);
    return samples.slice(s, e);
  });
  return { parts, shortestCut, longestOther };
}

/**
 * 声を置くフレームを決める。基本は「場面の頭 + offset」。
 * 場面の終わり（の 0.15 秒前）からはみ出すなら、はみ出す分だけ前へずらす（場面の頭より前にはしない）。
 * それでも収まらないときは overflowSec に、はみ出す秒を入れる。
 */
export function placeSegment(sceneInfo, offsetSec, durationSec) {
  const sceneStart = sceneInfo.start / FPS;
  const sceneEnd = (sceneInfo.start + sceneInfo.frames) / FPS;
  let start = sceneStart + offsetSec;
  const limit = sceneEnd - 0.15;
  if (start + durationSec > limit) start = Math.max(sceneStart, limit - durationSec);
  const overflowSec = Math.max(0, start + durationSec - sceneEnd);
  return {
    startFrame: Math.round(start * FPS),
    durationFrames: Math.ceil(durationSec * FPS),
    overflowSec: Math.round(overflowSec * 100) / 100,
  };
}

/** Remotion が持っている ffmpeg / ffprobe の場所（無ければ PATH の物） */
export function findFfTool(name) {
  const exe = process.platform === "win32" ? `${name}.exe` : name;
  const dir = path.join(VIDEO_DIR, "node_modules", "@remotion");
  if (fs.existsSync(dir)) {
    for (const d of fs.readdirSync(dir)) {
      if (!d.startsWith("compositor-")) continue;
      const p = path.join(dir, d, exe);
      if (fs.existsSync(p)) return p;
    }
  }
  return name;
}
