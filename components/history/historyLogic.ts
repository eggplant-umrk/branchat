// 決まったこと全体の変わった記録（/projects/[projectId]/history）の、画面に依らない計算（第7周、担当 HA）
// 単体テストは tests/unit/history.test.ts

import type { Json, MainItemKind, MergeOp } from "@/lib/types/database";

/** 記録で比べる列（取り消しの RPC revert_main_history が戻す列と同じ） */
export const HISTORY_FIELDS = [
  "kind",
  "title",
  "body",
  "status",
  "conclusion",
  "assignee_id",
  "due_date",
  "ball_holder_id",
  "next_review_date",
] as const;
export type HistoryField = (typeof HISTORY_FIELDS)[number];

export const HISTORY_FIELD_LABEL: Record<HistoryField, string> = {
  kind: "種類",
  title: "タイトル",
  body: "本文",
  status: "状態",
  conclusion: "結論",
  assignee_id: "担当者",
  due_date: "期限",
  ball_holder_id: "番の人",
  next_review_date: "次に見直す日",
};

/** 計算に使う記録の形（main_history の行から要る所だけ） */
export type HistoryLike = {
  id: string;
  main_item_id: string | null;
  op: MergeOp;
  before: Json | null;
  after: Json | null;
  created_at: string;
  reverts_history_id: string | null;
};

/** main_history の before / after（jsonb）から列の値を文字列で取り出す */
export function readField(snapshot: Json | null, field: string): string | null {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return null;
  const value = snapshot[field];
  if (value === null || value === undefined) return null;
  return typeof value === "string" ? value : String(value);
}

export type FieldChange = { field: HistoryField; before: string | null; after: string | null };

/** 変わった列（追加は入った値のある列） */
export function changedFields(entry: Pick<HistoryLike, "op" | "before" | "after">): FieldChange[] {
  return HISTORY_FIELDS.map((field) => ({
    field,
    before: readField(entry.before, field),
    after: readField(entry.after, field),
  })).filter((c) => (entry.op === "add" ? c.after !== null && c.after !== "" : (c.before ?? "") !== (c.after ?? "")));
}

/**
 * 画面に出す変わった列。決定には状態（未完了・完了）を出さない（決定は済ませるものではないため。第8周）。
 * やること・保留は changedFields のまま
 */
export function shownChanges(entry: Pick<HistoryLike, "op" | "before" | "after">): FieldChange[] {
  const changes = changedFields(entry);
  return entryKind(entry) === "decision" ? changes.filter((c) => c.field !== "status") : changes;
}

/** 置き換え（発言から決まったことにする）で「置き換え済み」になった記録 */
export function isSupersede(entry: Pick<HistoryLike, "op" | "after">): boolean {
  return entry.op === "close" && readField(entry.after, "status") === "superseded";
}

/**
 * 取り消せるか（画面の出し分け。本当に取り消せるかは RPC が確かめる）
 * - not_revertible：追加・置き換えの記録（ボタンを出さない）
 * - reverted：もう取り消してある
 * - item_missing：項目が消されている
 * - changed_after：そのあとに同じ項目がさらに変わっている
 * - ok：取り消せる
 */
export type RevertState = "not_revertible" | "reverted" | "item_missing" | "changed_after" | "ok";

export function revertState(entry: HistoryLike, all: readonly HistoryLike[]): RevertState {
  if (entry.op === "add" || isSupersede(entry)) return "not_revertible";
  if (all.some((h) => h.reverts_history_id === entry.id)) return "reverted";
  if (!entry.main_item_id) return "item_missing";
  const at = Date.parse(entry.created_at);
  const later = all.some(
    (h) => h.id !== entry.id && h.main_item_id === entry.main_item_id && Date.parse(h.created_at) > at,
  );
  return later ? "changed_after" : "ok";
}

/** 記録の種類（kind）：後 → 前の順に見る */
export function entryKind(entry: Pick<HistoryLike, "before" | "after">): MainItemKind | null {
  const v = readField(entry.after, "kind") ?? readField(entry.before, "kind");
  return v === "decision" || v === "task" || v === "pending" ? v : null;
}

export type HistoryFilter = {
  /** 言葉（空なら絞らない）。項目の題名・本文・結論・話し合いの名前から探す */
  text: string;
  /** 種類（空なら絞らない） */
  kind: MainItemKind | "";
  /** 人の id（空なら絞らない）。変えた人・反映した人・反映のお願いを出した人 */
  person: string;
};

export const EMPTY_FILTER: HistoryFilter = { text: "", kind: "", person: "" };

/**
 * 絞り込み。words は記録ごとの探す文字（題名・話し合いの名前など）、who は記録ごとの人の id
 * （反映のお願いからの記録は、出した人と反映した人の 2 人。どちらかが合えば出す）
 */
export function matchesFilter(
  entry: Pick<HistoryLike, "before" | "after">,
  filter: HistoryFilter,
  extra: { words: readonly (string | null | undefined)[]; who: string | null | readonly (string | null)[] },
): boolean {
  if (filter.kind && entryKind(entry) !== filter.kind) return false;
  if (filter.person) {
    const who = typeof extra.who === "string" || extra.who === null ? [extra.who] : extra.who;
    if (!who.includes(filter.person)) return false;
  }
  const q = filter.text.trim().toLowerCase();
  if (q) {
    const hay = [
      ...extra.words,
      ...(["title", "body", "conclusion"] as const).flatMap((f) => [readField(entry.before, f), readField(entry.after, f)]),
    ]
      .filter((s): s is string => !!s)
      .join("\n")
      .toLowerCase();
    if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  return true;
}

/**
 * 反映のお願いからの記録の「誰が」（第8周 F8：出した人と反映した人の 2 人の流れに見せる）
 * - 2 人が違う：「営業 が … を出し → PM が確かめて反映」（エンジニアモードは「… PR を出し → PM がマージ」）
 * - 同じ人・出した人が分からない：反映した人だけ（「PM が … を反映」）
 * 名前は表示名（退会・退出の言い方に直したもの）を渡す。requester が undefined なら出した人は分からない
 */
export type HandOff =
  | { kind: "pair"; requester: string; merger: string; mergedVerb: string }
  | { kind: "single"; merger: string };

export function describeHandOff(
  requester: string | undefined,
  merger: string,
  sameId: boolean,
  engineer: boolean,
): HandOff {
  if (requester === undefined || sameId || requester === merger) return { kind: "single", merger };
  return { kind: "pair", requester, merger, mergedVerb: engineer ? "がマージ" : "が確かめて反映" };
}

/** 取り消しの RPC のエラーを日本語にする（ほかのエラーなら null） */
export function revertErrorMessage(message: string): string | null {
  if (message.includes("changed_after")) {
    return "このあとに同じ項目がさらに変わっているため、取り消せません。新しい変更から順に取り消してください。";
  }
  if (message.includes("already_reverted")) return "この変更はもう取り消してあります。画面を読み直してください。";
  if (message.includes("not_owner")) return "変更を取り消せるのは管理する人だけです。";
  if (message.includes("cannot_revert_add")) {
    return "追加の記録は取り消せません（項目を消すことになるため）。要らなければ項目を終えてください。";
  }
  if (message.includes("cannot_revert_supersede")) {
    return "置き換えの記録は取り消せません（新しい項目と食い違うため）。";
  }
  if (message.includes("person_not_member")) {
    return "前の担当者・番の人がもうメンバーではないため、取り消せません。";
  }
  if (message.includes("item_missing")) return "項目が消されているため、取り消せません。";
  if (message.includes("not_found")) return "記録が見つからないか、権限がありません。";
  return null;
}
