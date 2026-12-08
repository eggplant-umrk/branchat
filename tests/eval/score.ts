// AI の下書き（受け取る側で整えたあとの DraftItem[]）を、見本の正解と比べて外れを数える。
// 外れ＝拾い漏れ・余計な項目・種類の取り違え・担当の取り違え／抜け・期限の取り違え／抜け・同じことを 2 つ

import type { DraftItem } from "@/lib/ai/contracts";
import type { PromptMember } from "@/lib/ai/draft";
import type { EvalScene, ExpectedItem } from "./scenes";

export type MissKind = "拾い漏れ" | "余計な項目" | "種類" | "担当の抜け" | "担当の取り違え" | "期限の抜け" | "期限の取り違え" | "同じことを 2 つ";

export type Miss = { kind: MissKind; detail: string };

function itemText(item: DraftItem): string {
  return `${item.title ?? ""}\n${item.body ?? ""}`;
}

/** 担当の名前：欄に入っていればメンバーの名前、無ければ本文の「担当：○○」 */
function assigneeOf(item: DraftItem, members: PromptMember[]): string | undefined {
  if (item.assignee_id) return members.find((m) => m.id === item.assignee_id)?.name ?? item.assignee_id;
  return item.body?.match(/担当[：:]\s*(.+)/)?.[1]?.trim();
}

function checkFields(exp: ExpectedItem, item: DraftItem, members: PromptMember[]): Miss[] {
  const misses: Miss[] = [];
  const onlyTask = exp.kinds.length === 1 && exp.kinds[0] === "task";
  const asTask = item.kind === "task" || onlyTask;

  if (!exp.kinds.includes(item.kind as never)) {
    misses.push({ kind: "種類", detail: `${exp.label}：${item.kind ?? "（なし）"}` });
  }
  if (exp.assignee && asTask) {
    const named = assigneeOf(item, members);
    const text = `${itemText(item)}\n${named ?? ""}`;
    const names = Array.isArray(exp.assignee) ? exp.assignee : [exp.assignee];
    if (!names.some((n) => text.includes(n))) {
      misses.push(
        named
          ? { kind: "担当の取り違え", detail: `${exp.label}：${named}` }
          : { kind: "担当の抜け", detail: exp.label },
      );
    }
  }
  if (exp.due !== undefined && asTask) {
    if (exp.due && item.due_date !== exp.due) {
      misses.push(
        item.due_date
          ? { kind: "期限の取り違え", detail: `${exp.label}：${item.due_date}` }
          : { kind: "期限の抜け", detail: exp.label },
      );
    } else if (exp.due === null && item.due_date) {
      misses.push({ kind: "期限の取り違え", detail: `${exp.label}：${item.due_date}（書かれていない）` });
    }
  }
  if (exp.review === null && item.next_review_date) {
    misses.push({ kind: "期限の取り違え", detail: `${exp.label}：見直す日 ${item.next_review_date}（あいまいな言い方）` });
  }
  return misses;
}

/** 1 回分の出力を数える */
export function scoreRun(scene: EvalScene, items: DraftItem[], members: PromptMember[]): Miss[] {
  const misses: Miss[] = [];
  const byExpected = new Map<number, DraftItem[]>();

  for (const item of items) {
    const text = itemText(item);
    const e = scene.expected.findIndex((exp) => exp.match(text, item));
    if (e >= 0) {
      byExpected.set(e, [...(byExpected.get(e) ?? []), item]);
      continue;
    }
    if (scene.optional?.some((o) => o.match(text, item))) continue;
    const what = item.title ?? `${item.op} ${item.target_main_item_id ?? ""}`;
    misses.push({ kind: "余計な項目", detail: `${item.kind ?? item.op}「${what}」` });
  }

  scene.expected.forEach((exp, e) => {
    const hits = byExpected.get(e) ?? [];
    if (hits.length === 0) {
      misses.push({ kind: "拾い漏れ", detail: exp.label });
      return;
    }
    // 種類の合うものを本命にし、残りは「同じことを 2 つ」
    const best = hits.find((h) => exp.kinds.includes(h.kind as never)) ?? hits[0];
    misses.push(...checkFields(exp, best, members));
    for (const h of hits) {
      if (h !== best) misses.push({ kind: "同じことを 2 つ", detail: `${exp.label}：${h.kind}「${h.title ?? ""}」` });
    }
  });
  return misses;
}
