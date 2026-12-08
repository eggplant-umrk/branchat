// 見直し日を延ばすときの日付の計算（担当G）。日付は "YYYY-MM-DD"（その人の端末の日付）で扱う

/** Date → "YYYY-MM-DD"（端末の日付） */
export function toDateString(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "YYYY-MM-DD" に日数を足す */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return toDateString(new Date(y, m - 1, d + days));
}

/**
 * 延ばしたあとの見直し日。今の見直し日と今日の遅いほうを起点にする
 * （見直し日を過ぎた項目を +1 日しても、まだ過去の日付のままにならないように）
 */
export function extendReviewDate(current: string | null, days: number, now: Date = new Date()): string {
  const today = toDateString(now);
  const base = current && current > today ? current : today;
  return addDays(base, days);
}
