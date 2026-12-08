// 使い方の案内で、入力欄にあらかじめ入れておく見本の文（題名と最初の発言）。画面に依らない部分。
// 案内の歩み「話し合いを始める」で題名の欄に、「話す」で入力欄に入れる（使う人は「送信」などを押すだけ）。
// 発言は、AI が「決まったこと」と「やること」を下書きにできる中身にする（決めたこと・誰が・いつまで）
// 第8周：営業の見本はデモのプロジェクト（A 社への新サービスの提案）にそろえる。
//        日付は決まった日にせず、見本を出す日から数えた先の日にする（前は「11 月 15 日」で、過ぎた日になっていた）
// 第8周 F12：営業の見本は、AI の下書きで「決定」と期限が出るように、決まったこと（〜で決定）と期限（「12 月 4 日（金）までに」）を
//        はっきり書く。前の「今週の金曜まで」は、日曜に見ると過ぎた日（その週の金曜）に読まれて期限が入らなかった
// 第9周 K1：場面の見本は「決定：…」「やること：…」の 2 行に分けて書き、期限はどれも月日と曜日にする
//        （1 文に混ぜると、AI の下書きが「やること」だけになることがあり、「来週の月曜」は期限にならなかった）

import type { DemoScene } from "@/lib/types/database";

export type TourSample = { title: string; message: string };

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"] as const;

/** 今日から 14 日たった日以降の、最初の土曜日（行事は土曜日に開く） */
export function bazaarDate(today: Date): Date {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 14);
  d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7));
  return d;
}

/** 今日から 3 日たった日以降の、最初の金曜日（営業の見本の期限。3〜9 日先で、過ぎた日にならない） */
export function salesDueDate(today: Date): Date {
  return weekdayFrom3Days(today, 5);
}

/** 今日から 3 日たった日以降の、最初の月曜日（PTA の見本の期限。3〜9 日先で、バザーの日より前） */
export function ptaDueDate(today: Date): Date {
  return weekdayFrom3Days(today, 1);
}

function weekdayFrom3Days(today: Date, weekday: number): Date {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 3);
  d.setDate(d.getDate() + ((weekday - d.getDay() + 7) % 7));
  return d;
}

/** 「12 月 19 日（土）」の形 */
export function formatJapaneseDate(d: Date): string {
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日（${WEEKDAYS[d.getDay()]}）`;
}

export function tourSamples(today: Date = new Date()): Record<DemoScene, TourSample> {
  return {
    sales: {
      title: "A 社への提案書の構成",
      message:
        `決定：A 社への提案書は、導入事例を先に見せる 3 部構成にします。\nやること：提案書の下書きは、営業が ${formatJapaneseDate(salesDueDate(today))}までに作ります。`,
    },
    pta: {
      title: "バザーの準備",
      message:
        `決定：バザーは ${formatJapaneseDate(bazaarDate(today))}に体育館で開きます。\nやること：出店の募集のお知らせは、役員が ${formatJapaneseDate(ptaDueDate(today))}までに配ります。`,
    },
    dev: {
      // 見本の「決まったこと」（ログイン・金額・表の名前・次の機能）と作業の記録に無い決定にする
      // （ほぼ同じ決定があると、AI の下書きから決定が落ちる）
      title: "データのバックアップの取り方",
      message:
        `決定：データのバックアップは、毎日 1 回、自動で取ります。\nやること：バックアップから戻す手順は、自分が ${formatJapaneseDate(salesDueDate(today))}までに書きます。`,
    },
  };
}

/** 今日の見本（日付の入る見本は、読み込んだときの日付で作る） */
export const TOUR_SAMPLES: Record<DemoScene, TourSample> = tourSamples();

/** 場面が分からないとき（ふつうのアカウント）の見本 */
export const DEFAULT_TOUR_SAMPLE: TourSample = {
  title: "次の打ち合わせの進め方",
  message: "次の打ち合わせは毎週火曜の 10 時にすることに決めました。案内は自分が今日中に送ります。",
};

export function tourSampleFor(scene: DemoScene | null, today: Date = new Date()): TourSample {
  return scene ? tourSamples(today)[scene] : DEFAULT_TOUR_SAMPLE;
}
