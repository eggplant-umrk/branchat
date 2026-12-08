// 書き出した動画の確かめ：長さ（90 秒以内か）と、声のある所・無い所の音の大きさ
//
//   npm run check-audio                      out/branchat-demo.mp4 を測る
//   npm run check-audio -- out/別の名前.mp4   ほかのファイルを測る（--max=<秒> で長さの上限を変えられる）
//
// ffmpeg / ffprobe は Remotion が持っている物（node_modules/@remotion/compositor-*/）を使う（PATH に無くても動く）。
// 声の場所は src/voice/segments.json（make-voice.mjs が書く）から取る。音の大きさの測り方は下の decodePcm の説明を参照。
// ・声のある所：各声の頭と終わりを 0.1 秒ずつ削った範囲（声 + 下げた BGM）
// ・声の無い所：声と声のあいだで、BGM の切り替わり（前後 0.5 秒）と頭 0.5 秒・最後の 3.5 秒（フェード）を除いた 1 秒以上の範囲（BGM だけ）
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { FPS, SEGMENTS_JSON, VIDEO_DIR, findFfTool, readWav } from "./lib.mjs";

const args = process.argv.slice(2);
const file = path.resolve(VIDEO_DIR, args.find((a) => !a.startsWith("--")) ?? "out/branchat-demo.mp4");
const maxSec = Number((args.find((a) => a.startsWith("--max=")) ?? "--max=90").slice(6));
// --from-frame=<N>：本編の N フレーム目から書き出した一部（--frames=N-M）を測るとき
const fromSec = Number((args.find((a) => a.startsWith("--from-frame=")) ?? "--from-frame=0").slice(13)) / FPS;
const BGM_DUCK_DB = 20 * Math.log10(0.05 / 0.35); // audio.tsx の BGM_LEVEL と同じ（-16.9 dB）

const ffmpeg = findFfTool("ffmpeg");
const ffprobe = findFfTool("ffprobe");

function run(cmd, cmdArgs) {
  const r = spawnSync(cmd, cmdArgs, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new Error(`${path.basename(cmd)} を動かせません：${r.error.message}`);
  return { out: r.stdout ?? "", err: r.stderr ?? "", code: r.status };
}

function probe() {
  const r = run(ffprobe, ["-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "json", file]);
  if (r.code !== 0) throw new Error(`ffprobe が読めません：${r.err.trim()}`);
  const j = JSON.parse(r.out);
  return { duration: Number(j.format?.duration), hasAudio: (j.streams ?? []).some((s) => s.codec_type === "audio") };
}

// Remotion の ffmpeg は小さな作りで volumedetect / ebur128 / astats が無い。
// そこで音を 1 回だけ WAV（48 kHz・モノラル・16 bit）に直して、平均（RMS）と最大を Node で数える。
// 全体のラウドネスは、Remotion の ffmpeg にもある loudnorm の測定（print_format=json）で取る。
const PCM_RATE = 48000;
let pcmCache = null;
function decodePcm() {
  if (pcmCache) return pcmCache;
  const r = spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-i", file, "-vn", "-ac", "1", "-ar", String(PCM_RATE), "-acodec", "pcm_s16le", "-f", "wav", "-"], {
    maxBuffer: 1024 * 1024 * 1024,
  });
  if (r.error || r.status !== 0) throw new Error(`ffmpeg で音を取り出せません：${r.error?.message ?? r.stderr?.toString().trim()}`);
  // 生の PCM の出力（s16le）も無い作りなので WAV で受け取って読む（流しながら書いた WAV の長さの欄は readWav が直す）
  pcmCache = readWav(r.stdout).samples;
  return pcmCache;
}

/** 範囲の平均（RMS）と最大の大きさ（dBFS。volumedetect の mean_volume / max_volume と同じ考え方） */
function volumedetect(from, len) {
  const pcm = decodePcm();
  const a = Math.max(0, Math.round(from * PCM_RATE));
  const b = Math.min(pcm.length, Math.round((from + len) * PCM_RATE));
  let sum = 0;
  let peak = 0;
  for (let i = a; i < b; i++) {
    const v = pcm[i] / 32768;
    sum += v * v;
    if (Math.abs(v) > peak) peak = Math.abs(v);
  }
  const n = Math.max(1, b - a);
  const db = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
  return { mean: db(Math.sqrt(sum / n)), max: db(peak) };
}

/** 全体のラウドネス（loudnorm の測定だけ使う。書き換えはしない） */
function loudness() {
  const r = run(ffmpeg, ["-hide_banner", "-nostats", "-i", file, "-vn", "-af", "loudnorm=print_format=json", "-f", "null", "-"]);
  const m = r.err.match(/\{[\s\S]*"input_i"[\s\S]*?\}/);
  if (!m) return { I: "?", LRA: "?", peak: "?" };
  const j = JSON.parse(m[0]);
  return { I: j.input_i, LRA: j.input_lra, peak: j.input_tp };
}

/** dB の平均（音の強さで平均してから dB に戻す） */
const meanDb = (list) => {
  const xs = list.filter((x) => Number.isFinite(x));
  if (xs.length === 0) return NaN;
  return 10 * Math.log10(xs.reduce((a, x) => a + 10 ** (x / 10), 0) / xs.length);
};
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : String(x));

function main() {
  if (!fs.existsSync(file)) throw new Error(`ファイルがありません：${path.relative(VIDEO_DIR, file)}（先に npm run render）`);
  const { duration, hasAudio } = probe();
  const okLen = duration <= maxSec;
  console.log("ファイル：%s", path.relative(VIDEO_DIR, file));
  console.log("長さ：%s 秒（上限 %d 秒）%s", duration.toFixed(2), maxSec, okLen ? "… OK" : "… 長すぎます");
  if (!hasAudio) {
    console.log("音：入っていません（声も BGM も無い書き出し）");
    process.exit(okLen ? 0 : 1);
  }

  const L = loudness();
  console.log("全体：統合ラウドネス %s LUFS・ラウドネスの幅 %s LU・最大（トゥルーピーク）%s dBFS", L.I, L.LRA, L.peak);

  const segs = JSON.parse(fs.readFileSync(SEGMENTS_JSON, "utf8")).segments ?? [];
  const voice = segs
    .map((s) => ({ scene: s.scene, a: s.startFrame / FPS - fromSec, b: (s.startFrame + s.durationFrames) / FPS - fromSec }))
    .filter((v) => v.a < duration && v.b > 0)
    .sort((x, y) => x.a - y.a);

  if (voice.length === 0) {
    const v = volumedetect(0.5, Math.max(0.5, duration - 4));
    console.log("声：src/voice/segments.json に声がありません。BGM だけの大きさ：平均 %s dB・最大 %s dB", f1(v.mean), f1(v.max));
    process.exit(okLen ? 0 : 1);
  }

  console.log("\n声のある所（声 + 下げた BGM）");
  const vMeans = [];
  for (const v of voice) {
    const a = Math.max(0, v.a + 0.1);
    const b = Math.min(v.b - 0.1, duration);
    if (b - a < 0.3) continue;
    const r = volumedetect(a, b - a);
    vMeans.push(r.mean);
    console.log("  %s  %s〜%s 秒  平均 %s dB・最大 %s dB", v.scene.padEnd(10), a.toFixed(1).padStart(5), b.toFixed(1).padStart(5), f1(r.mean), f1(r.max));
  }

  console.log("\n声の無い所（BGM だけ）");
  const quiet = [];
  let cursor = 0.5;
  for (const v of [...voice, { a: duration - 3.5 + 0.5, b: duration }]) {
    const a = cursor;
    const b = v.a - 0.5;
    if (b - a >= 1) quiet.push([a, b]);
    cursor = Math.max(cursor, v.b + 0.5);
  }
  const qMeans = [];
  for (const [a, b] of quiet) {
    const r = volumedetect(a, b - a);
    qMeans.push(r.mean);
    console.log("  %s〜%s 秒  平均 %s dB・最大 %s dB", a.toFixed(1).padStart(5), b.toFixed(1).padStart(5), f1(r.mean), f1(r.max));
  }
  if (qMeans.length === 0) console.log("  （1 秒以上の声の無い所がありません）");

  const vm = meanDb(vMeans);
  const qm = meanDb(qMeans);
  console.log("\nまとめ");
  console.log("  声のある所の平均 %s dB／声の無い所（BGM だけ）の平均 %s dB", f1(vm), f1(qm));
  if (Number.isFinite(vm) && Number.isFinite(qm) && qm > -80) {
    // 声の下の BGM は、声の無い所の BGM から BGM_DUCK_DB 下げた大きさ（設定どおりなら）
    const bgmUnder = qm + BGM_DUCK_DB;
    const gap = vm - bgmUnder;
    console.log("  声の下の BGM（見積もり）%s dB → 声との差 およそ %s dB（めやす 15〜20 dB）%s", f1(bgmUnder), f1(gap), gap >= 15 ? "… OK" : "… BGM が大きめ。audio.tsx の BGM_LEVEL を下げる");
  } else {
    console.log("  BGM が入っていないので、声と BGM の差は測れません（BGM を置いてから書き出し直す）");
  }
  process.exit(okLen ? 0 : 1);
}

try {
  main();
} catch (e) {
  console.error("止まりました：", e instanceof Error ? e.message : e);
  process.exit(1);
}
