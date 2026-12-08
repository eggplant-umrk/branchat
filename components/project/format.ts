// 日付・時刻の表示

/** "2026-11-28" → "2026/11/28" */
export function formatDate(date: string): string {
  return date.replaceAll("-", "/");
}

/** timestamptz → "11/28 14:05"（今年でなければ年も出す） */
export function formatDateTime(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const md = `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return d.getFullYear() === now.getFullYear() ? md : `${d.getFullYear()}/${md}`;
}
