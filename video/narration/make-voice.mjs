// ナレーションの声を Gemini の音声合成（TTS）で作り、場面ごとに切り分ける。
//
//   npm run voice -- --dry-run      送る中身（文と設定）と、場面ごとの長さの見積もりを表示するだけ（API は呼ばない）
//   npm run voice                   API を 1 回だけ呼んで全文の声を作り、場面ごとに切る（無料枠は 1 日 10 回。むやみに流さない）
//   npm run voice -- --split-only   作ってある narration/out/voice-full.wav を切り直すだけ（API は呼ばない）
//   npm run voice -- --split-only --cuts=7.98,12.11,...   切れ目の無音の始まりの秒を指定して切り直す（文の途中の間のほうが長いとき）
//   npm run voice -- --only=switch,history   その場面の文だけ API を 1 回呼んで作り、ほかの場面の声はそのまま使う（narration/out/voice-only.wav）
//   npm run voice -- --place-only   声のファイルはそのままで、場面の長さに合わせて置く秒だけ作り直す（API は呼ばない）
//   声のファイルの名前は lines.json の file（無ければ「番号-場面.wav」）
//   そのほか：--voice=<声の名前>  --model=<モデル名>  --min-gap=<秒>（区切りとみなす無音の短さの下限）
//
// 資料（2026-11-28 に確認）：https://aistudio.google.com/docs/speech-generation
//   ・POST https://generativelanguage.googleapis.com/v1beta/interactions（キーは x-goog-api-key ヘッダー）
//   ・本文：model / input[{type:"user_input", content[{type:"text", text, annotations[{type:"speech_metadata", style}]}]}]
//           / response_format{type:"audio"} / generation_config{speech_config[{voice}]}
//   ・応答：steps[] の type="model_output" の content[] の type="audio" の data（base64）。
//           stream なしの既定は WAV（24 kHz・モノラル・16 bit）。念のため RIFF の頭が無ければ生の PCM とみなして WAV にする
//   ・間の指示は文の中の <short pause> / <long pause>（日本語の文でも英語のタグのほうがよいとある）、話し方は style に
//   ・日本語は gemini-3.8-flash-tts / gemini-3.8-flash-lite-tts の両方が対応
//
// キーは環境変数 GEMINI_API_KEY か、本体（リポジトリの一番上）の .env.local の GEMINI_API_KEY を読む。値は表示しない。
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  FPS,
  PUBLIC_DIR,
  RAW_DIR,
  RAW_WAV,
  SCENE_BREAK,
  SEGMENTS_JSON,
  VIDEO_DIR,
  VOICE_PUBLIC_DIR,
  buildFullText,
  placeSegment,
  readLines,
  readSceneFrames,
  readWav,
  readingChars,
  splitBySilence,
  writeWav,
} from "./lib.mjs";

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";
// 長いナレーション・難しい発音向けとされる Flash（Flash-Lite は大量生成・速さ向け）
const DEFAULT_MODEL = "gemini-3.8-flash-tts";
// 声の候補：Charon（Informative）・Schedar（Even）・Sulafat（Warm）。おすすめは Charon（理由は script.md）
const DEFAULT_VOICE = "Charon";
const SAMPLE_RATE = 24000;
const CHARS_PER_SEC = 6.5; // 見積もりの速さ（1 秒に 6〜7 文字の真ん中）

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name, fallback) => {
  const a = args.find((x) => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : fallback;
};
const model = opt("model", DEFAULT_MODEL);
const voice = opt("voice", DEFAULT_VOICE);
const minGapSec = Number(opt("min-gap", "0.35"));
const cutsOpt = opt("cuts", "");
const cutsSec = cutsOpt ? cutsOpt.split(",").map(Number) : null;
const onlyScenes = opt("only", "") ? opt("only", "").split(",") : null;
const ONLY_WAV = path.join(RAW_DIR, "voice-only.wav");

const { style, lines } = readLines();
/** 声のファイルの場所（public/ から）。lines.json の file があればそれ */
const lineFile = (l, i) => l.file ?? `voice/${String(i + 1).padStart(2, "0")}-${l.scene}.wav`;
const targetLines = onlyScenes ? lines.filter((l) => onlyScenes.includes(l.scene)) : lines;
if (onlyScenes && targetLines.length !== onlyScenes.length) throw new Error(`--only の場面が lines.json にありません：${onlyScenes.join(",")}`);
const { scenes } = readSceneFrames();
const sceneOf = (name) => {
  const s = scenes.find((x) => x.scene === name);
  if (!s) throw new Error(`lines.json の場面「${name}」が scenes.tsx の V2_DURATION にありません`);
  return s;
};

function buildRequest() {
  return {
    model,
    input: [
      {
        type: "user_input",
        content: [{ type: "text", text: buildFullText(targetLines), annotations: [{ type: "speech_metadata", style }] }],
      },
    ],
    response_format: { type: "audio" },
    generation_config: { speech_config: [{ voice }] },
  };
}

function printEstimate() {
  console.log("場面ごとの見積もり（1 秒に %s 文字で計算。読みの文字数は英字をカナに直して数えた数）", CHARS_PER_SEC);
  console.log("場面        | 場面の秒        | 声の始まり | 文字 | 見積もり | 余り");
  let totalChars = 0;
  for (const l of lines) {
    const s = sceneOf(l.scene);
    const chars = readingChars(l.text);
    totalChars += chars;
    const est = chars / CHARS_PER_SEC;
    const a = s.start / FPS;
    const b = (s.start + s.frames) / FPS;
    const room = b - (a + l.offset) - est;
    console.log(
      `${l.scene.padEnd(11)} | ${a.toFixed(1).padStart(5)}〜${b.toFixed(1).padStart(5)} 秒 | ${(a + l.offset).toFixed(1).padStart(6)} 秒 | ${String(chars).padStart(4)} | ${est.toFixed(1).padStart(5)} 秒 | ${room.toFixed(1).padStart(4)} 秒${room < 0.3 ? "  ← 足りない" : ""}`,
    );
  }
  console.log("合計 %d 文字・見積もり %s 秒（間を除く）", totalChars, (totalChars / CHARS_PER_SEC).toFixed(1));
}

/** GEMINI_API_KEY を探す（値は返すだけで、どこにも出さない） */
function readApiKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY.trim();
  const candidates = [path.resolve(VIDEO_DIR, "..", ".env.local")];
  try {
    // worktree のときは本体の場所（.git の親）も見る
    const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: VIDEO_DIR, encoding: "utf8" }).trim();
    candidates.push(path.join(path.dirname(common), ".env.local"));
  } catch {
    /* git が無くても続ける */
  }
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const m = fs.readFileSync(file, "utf8").match(/^\s*GEMINI_API_KEY\s*=\s*(.*)$/m);
    const value = m?.[1].trim().replace(/^["']|["']$/g, "");
    if (value) return value;
  }
  throw new Error("GEMINI_API_KEY が見つかりません（環境変数か、本体の .env.local に入れてください）");
}

/** 応答から音声（base64）を取り出す */
function extractAudio(body) {
  const audios = [];
  for (const step of body?.steps ?? []) {
    if (step?.type !== "model_output") continue;
    for (const c of step.content ?? []) if (c?.type === "audio" && typeof c.data === "string") audios.push(c);
  }
  // 念のため SDK と同じ名前（output_audio）の形も見る
  if (audios.length === 0 && typeof body?.output_audio?.data === "string") audios.push(body.output_audio);
  if (audios.length === 0) throw new Error("応答に音声がありません");
  return audios[audios.length - 1];
}

async function generate() {
  const key = readApiKey();
  console.log("Gemini の TTS を 1 回呼びます（モデル %s・声 %s）。1〜3 分かかることがあります…", model, voice);
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(buildRequest()),
    signal: AbortSignal.timeout(300_000),
  });
  const text = await res.text();
  fs.mkdirSync(RAW_DIR, { recursive: true });
  if (!res.ok) {
    fs.writeFileSync(path.join(RAW_DIR, "last-error.txt"), `${res.status}\n${text}`);
    throw new Error(`API がエラーを返しました（${res.status}）。中身は narration/out/last-error.txt。自動ではやり直しません`);
  }
  const body = JSON.parse(text);
  const audio = extractAudio(body);
  let buf = Buffer.from(audio.data, "base64");
  if (buf.toString("ascii", 0, 4) !== "RIFF") {
    // 生の PCM（audio/l16）なら WAV の頭を付ける
    const pcm = new Int16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length - (buf.length % 2)));
    buf = writeWav(pcm, SAMPLE_RATE, 1);
  }
  fs.writeFileSync(onlyScenes ? ONLY_WAV : RAW_WAV, buf);
  // 音声を除いた応答（使った量などの確認用）
  const lite = JSON.parse(text, (k, v) => (k === "data" && typeof v === "string" && v.length > 200 ? `<base64 ${v.length} 文字>` : v));
  fs.writeFileSync(path.join(RAW_DIR, "last-response.json"), JSON.stringify(lite, null, 2));
  console.log("1 本の声を保存しました：%s", onlyScenes ? "narration/out/voice-only.wav" : "narration/out/voice-full.wav");
}

function split() {
  const raw = onlyScenes ? ONLY_WAV : RAW_WAV;
  if (!fs.existsSync(raw)) throw new Error(`${path.relative(VIDEO_DIR, raw)} がありません（先に npm run voice）`);
  const wav = readWav(fs.readFileSync(raw));
  console.log("1 本の声：%s 秒（%d Hz）", (wav.samples.length / wav.sampleRate).toFixed(1), wav.sampleRate);
  const { parts, shortestCut, longestOther } = splitBySilence(wav, targetLines.length, { minGapSec, cutsSec });
  if (targetLines.length > 1) {
    console.log("区切りに使った無音のいちばん短いもの %s 秒／使わなかった無音のいちばん長いもの %s 秒", shortestCut.toFixed(2), longestOther.toFixed(2));
    if (longestOther > shortestCut * 0.8) console.log("  ※ 差が小さいので、切れ目が場面とずれていないか耳で確かめてください");
  }
  fs.mkdirSync(VOICE_PUBLIC_DIR, { recursive: true });
  parts.forEach((pcm, k) => {
    const l = targetLines[k];
    fs.writeFileSync(path.join(PUBLIC_DIR, lineFile(l, lines.indexOf(l))), writeWav(pcm, wav.sampleRate, 1));
  });
  place();
}

/** すべての場面の声を、場面の頭 + offset に置く（声のファイルの長さを読む） */
function place() {
  const segments = [];
  console.log("場面        | 置く秒        | 声の長さ | 場面からはみ出し");
  lines.forEach((l, i) => {
    const file = lineFile(l, i);
    const full = path.join(PUBLIC_DIR, file);
    if (!fs.existsSync(full)) throw new Error(`声のファイルがありません：public/${file}`);
    const wav = readWav(fs.readFileSync(full));
    const durationSec = wav.samples.length / wav.sampleRate;
    const p = placeSegment(sceneOf(l.scene), l.offset, durationSec);
    segments.push({ scene: l.scene, file, startFrame: p.startFrame, durationFrames: p.durationFrames });
    console.log(
      `${l.scene.padEnd(11)} | ${(p.startFrame / FPS).toFixed(2).padStart(6)} 秒〜 | ${durationSec.toFixed(2).padStart(5)} 秒 | ${p.overflowSec > 0 ? `${p.overflowSec} 秒はみ出す ←` : "なし"}`,
    );
  });
  fs.mkdirSync(path.dirname(SEGMENTS_JSON), { recursive: true });
  fs.writeFileSync(SEGMENTS_JSON, JSON.stringify({ fps: FPS, model, voice, segments }, null, 2) + "\n");
  console.log("置く秒を src/voice/segments.json に書きました");
}

async function main() {
  if (flag("dry-run")) {
    console.log("送り先：POST %s（キーは x-goog-api-key ヘッダー。ここには出さない）", ENDPOINT);
    console.log("場面の区切りの印：%j\n", SCENE_BREAK);
    printEstimate();
    console.log("\n送る本文：");
    console.log(JSON.stringify(buildRequest(), null, 2));
    return;
  }
  if (flag("place-only")) return place();
  if (!flag("split-only")) await generate();
  split();
}

main().catch((e) => {
  console.error("止まりました：", e instanceof Error ? e.message : e);
  process.exit(1);
});
