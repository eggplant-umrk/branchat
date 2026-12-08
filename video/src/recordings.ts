// 実際の画面の録画をはめる場所。
// 中身は recordings.take.json（record/apply-take.cjs が録画の結果から書く。手で直してもよい）。
// null のあいだは仮の画面が出る。
//
//   file         … public/ からの場所（例：rec/demo-take-20261129T0900.webm）
//   startFromSec … 録画の何秒目から使うか
//   endAtSec     … 録画の何秒目まで使うか（その先は最後の画面で止める）
//   playbackRate … 速さ（場面に収まらないときは 1 より大きく、少し足りないときは少し小さく）
//   focus        … 寄る先（録画の中の位置。1640×756 の中の x・y・幅・高さ）。null なら寄らない
//   focusFrom/To … 寄り始め・寄り終わりのフレーム（枠が出てから数える）
import take from "./recordings.take.json";

export type Box = { x: number; y: number; w: number; h: number };

export type RecordingSource = {
  file: string;
  startFromSec?: number;
  /** 録画の何秒目まで使うか。そこから先は、場面の終わりまで最後の画面で止める */
  endAtSec?: number;
  playbackRate?: number;
  focus?: Box | null;
  /** 寄り始め・寄り終わり（枠の中のフレーム）。無ければ場面の決まった値 */
  focusFrom?: number;
  focusTo?: number;
} | null;

type Take = { draft: RecordingSource; switch: RecordingSource; confirm: RecordingSource; history: RecordingSource; list: RecordingSource };

export const RECORDINGS: Take = take as Take;

/** 録画（と仮の画面）の大きさ。record-demo.cjs の SIZE と同じ */
export const REC_SIZE = { width: 1640, height: 756 };
