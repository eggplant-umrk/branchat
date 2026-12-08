// 「前回見てから変わったこと」のまとめ（担当E。変化の中身は担当H）
// 純粋な関数だけ。前回の時刻（touch_project_visit の戻り値）と、読み込んだ行を受け取ってまとめる。
//
// 何を「変わった」とみなすか（どれも前回の時刻より後のもの）
//   決定・追加：main 項目が作られた（created_at）。決定事項は「決定」、やること・保留事項は「追加」
//   更新      ：前回より前からある main 項目が変わった（updated_at、または main_history の記録）
//   マージ    ：マージ依頼がマージされた（merged_at）
//   マージ待ち：マージ依頼がレビュー待ち（open）になった（opened_at。無い古い行は created_at）
//   新しいブランチ：ブランチが作られた（created_at）
//   新しい発言：前回より前からあるブランチに発言があった（last_message_at）
//
// 同じブランチを二重に数えない規則（担当H）
//   1 本のブランチは、次の順でいちばん上の欄にだけ出す：マージ ＞ マージ待ち ＞ 新しいブランチ ＞ 新しい発言
//   - 前回より後に作られたブランチでも、マージ・マージ待ちの行があれば「新しいブランチ」には出さない。
//     代わりにマージ（待ち）の行に「新しいブランチ」の印（newBranch）を付ける
//   - 前からあるブランチに新しい発言があっても、マージ・マージ待ちの行があれば「新しい発言」には出さない。
//     発言の件数と最後に話した人は、マージ（待ち）の行に載せる
//   - マージとマージ待ちは別のマージ依頼の出来事なので、両方あれば両方に出す（ふつうは起きない）
//
// 更新の中身（担当H）
//   前回より後の main_history の記録を、項目ごとに古い順に並べ、最初の記録の before と最後の記録の after を比べる
//   （途中で行って戻った分は出さない）。記録が無く updated_at だけが新しい項目は、中身なしで出す。
//
// 誰が変えたか（第4周 K）
//   決定・追加・更新の行に、前回より後の記録をやった人を「Bob が」の形で出す（古い順、同じ人は 1 回）。
//   手での記録は main_history.changed_by、マージでの記録はそのマージ依頼の merged_by。
//   マージでの記録は、依頼した人（created_by）がマージした人と違えば「Bob が出した反映のお願いを、Alice が反映」と出す。
//   退会して消えた人は「（退会したユーザー）」、id はあるが名前が読めない人は「（退出したメンバー）」。

import type {
  Branch,
  Json,
  MainHistory,
  MainItem,
  MainItemKind,
  MainItemStatus,
  MergeRequest,
  Message,
  Profile,
} from "@/lib/types/database";
import { MAIN_ITEM_KIND_LABEL, MAIN_ITEM_STATUS_LABEL } from "@/lib/types/database";

export type DigestItemInput = Pick<MainItem, "id" | "kind" | "title" | "status" | "created_at" | "updated_at">;
export type DigestHistoryInput = Pick<MainHistory, "main_item_id" | "merge_request_id" | "op" | "created_at"> &
  Partial<Pick<MainHistory, "before" | "after" | "manual" | "changed_by">>;
export type DigestBranchInput = Pick<Branch, "id" | "title" | "created_at" | "last_message_at">;
export type DigestMergeRequestInput = Pick<MergeRequest, "id" | "branch_id" | "status" | "created_at" | "merged_at"> & {
  /** open になった時刻。無ければ（古い行・渡さないとき）created_at を使う */
  opened_at?: string | null;
  /** マージした人（マージで変わった項目の「誰が」に使う）。退会すると null */
  merged_by?: string | null;
  /** 依頼した人（マージで変わった項目の「Bob が出した反映のお願いを、Alice が反映」に使う）。退会すると null。渡さなければマージした人だけ出す */
  created_by?: string | null;
};

/**
 * 変えた人。手での変更・依頼した人とマージした人が同じマージは名前だけ。
 * 依頼した人とマージした人が違うマージは、両方（「Bob が出した反映のお願いを、Alice が反映」と出す）
 */
export type Changer = string | { requester: string; merger: string };

/** 退会して消えた人（user_id・changed_by・merged_by が null になった人） */
export const DELETED_USER_LABEL = "（退会したユーザー）";
/** id はあるが名前が読めない人（プロジェクトから外れて profiles が見えなくなった人） */
export const LEFT_MEMBER_LABEL = "（退出したメンバー）";
/** 前回より後の発言（件数と最後に話した人を出すため） */
export type DigestMessageInput = Pick<Message, "branch_id" | "user_id" | "created_at">;
export type DigestProfileInput = Pick<Profile, "id" | "display_name">;

export type DigestInput = {
  /** 前回の時刻。初めて開いたときは null */
  since: string | null;
  mainItems: DigestItemInput[];
  history: DigestHistoryInput[];
  branches: DigestBranchInput[];
  mergeRequests: DigestMergeRequestInput[];
  /** 前回より後の発言。渡さなければ件数は出さない */
  messages?: DigestMessageInput[];
  /** 人の名前（番の人・担当・最後に話した人） */
  profiles?: DigestProfileInput[];
};

export type ItemChange = {
  id: string;
  kind: MainItemKind;
  title: string;
  status: MainItemStatus;
  /** 変わった時刻（いちばん新しいもの） */
  at: string;
  /** マージで変わったか（main_history にマージ依頼つきの記録がある） */
  viaMerge: boolean;
  /** 手で変わったか（main_history に manual = true の記録がある） */
  viaManual: boolean;
  /** 変わった所（「期限 12/1 → 12/8」「タイトルを変更」など）。わからなければ空 */
  details: string[];
  /**
   * 変えた人・足した人の名前（前回より後の記録を古い順に、重ねずに）。わからなければ空。
   * 手での変更は main_history.changed_by、マージでの変更はそのマージ依頼の created_by（依頼した人）と merged_by
   */
  changedBy: Changer[];
};

/** 前回より後の発言のまとめ */
export type MessageSummary = {
  /** 件数（読めた発言の数） */
  count: number;
  /** 最後に話した人の名前。わからなければ null */
  lastSpeaker: string | null;
};

export type MergeRequestChange = {
  id: string;
  branchId: string;
  /** ブランチが読めなければ null */
  branchTitle: string | null;
  at: string;
  /** ブランチが前回より後に作られた（「新しいブランチ」に重ねて出さない代わりの印） */
  newBranch: boolean;
  /** ブランチに前回より後の発言があれば、そのまとめ */
  messages: MessageSummary | null;
};

export type BranchChange = {
  id: string;
  title: string;
  at: string;
  /** 前回より後の発言のまとめ（無ければ null） */
  messages: MessageSummary | null;
};

export type Digest =
  | { firstVisit: true }
  | {
      firstVisit: false;
      since: string;
      decided: ItemChange[];
      added: ItemChange[];
      updated: ItemChange[];
      merged: MergeRequestChange[];
      waiting: MergeRequestChange[];
      newBranches: BranchChange[];
      activeBranches: BranchChange[];
      /** 全部の行数（0 なら「前回から変わったことはありません」） */
      total: number;
    };

/**
 * 時刻の文字列を比べられる数（マイクロ秒）にする（読めなければ NaN）。
 * DB の時刻はマイクロ秒まであり、Date はミリ秒までなので、4〜6 桁目は文字列から足す
 * （前回の時刻と同じミリ秒の中で起きた変化を落とさないため）
 */
function toMicros(value: string | null | undefined): number {
  if (!value) return Number.NaN;
  const ms = new Date(value).getTime();
  if (Number.isNaN(ms)) return Number.NaN;
  const fraction = /T[\d:]+\.(\d+)/.exec(value)?.[1] ?? "";
  const extraMicros = Number((fraction.slice(3, 6) || "0").padEnd(3, "0"));
  return ms * 1000 + extraMicros;
}

/** value が since より後か（どちらかが読めなければ false） */
function isAfter(value: string | null | undefined, sinceMicros: number): boolean {
  const ms = toMicros(value);
  return !Number.isNaN(ms) && ms > sinceMicros;
}

/** 2 つの時刻のうち新しいほう */
function later(a: string, b: string | null | undefined): string {
  if (!b) return a;
  return toMicros(b) > toMicros(a) ? b : a;
}

/** 新しいものが上 */
function byAtDesc<T extends { at: string }>(a: T, b: T): number {
  return toMicros(b.at) - toMicros(a.at);
}

/** "2026-12-01" → "12/1"（読めなければそのまま） */
export function formatShortDate(value: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(value);
  return m ? `${Number(m[1])}/${Number(m[2])}` : value;
}

/** main_history の before / after（jsonb）から列の値を文字列で取り出す */
function readField(snapshot: Json | null | undefined, field: string): string | null {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return null;
  const value = snapshot[field];
  if (value === null || value === undefined || value === "") return null;
  return typeof value === "string" ? value : String(value);
}

/** 変わった所として出す列と、その出し方（並びはこの順） */
const DETAIL_FIELDS: {
  field: string;
  label: string;
  show: "status" | "kind" | "person" | "date" | "text" | "conclusion";
}[] = [
  { field: "status", label: "状態", show: "status" },
  // 結論（担当L）：完了にしたときの「何に決めたか」。中身を短く出す
  { field: "conclusion", label: "結論", show: "conclusion" },
  { field: "ball_holder_id", label: "番の人", show: "person" },
  { field: "next_review_date", label: "見直し日", show: "date" },
  { field: "due_date", label: "期限", show: "date" },
  { field: "assignee_id", label: "担当", show: "person" },
  { field: "kind", label: "種類", show: "kind" },
  { field: "title", label: "タイトル", show: "text" },
  { field: "body", label: "本文", show: "text" },
];

/**
 * before と after を比べて、変わった所を短い言葉にする。
 * 例：「状態 未完了 → 完了」「番の人 Alice → Bob」「期限 12/1 → 12/8」「タイトルを変更」
 * 値が無いときは「なし」、名前がわからない人は「（不明）」
 */
export function describeChanges(
  before: Json | null | undefined,
  after: Json | null | undefined,
  names: ReadonlyMap<string, string>,
): string[] {
  // 追加（before が無い）や消された記録（after が無い）は比べない
  if (!before || !after) return [];
  const details: string[] = [];
  for (const { field, label, show } of DETAIL_FIELDS) {
    const b = readField(before, field);
    const a = readField(after, field);
    if (b === a) continue;
    // 決定には状態（未完了・完了）を出さない（変わった記録の画面と同じ。第9周）
    if (show === "status" && readField(after, "kind") === "decision") continue;
    if (show === "text") {
      details.push(`${label}を変更`);
      continue;
    }
    if (show === "conclusion") {
      if (a === null) {
        details.push(`${label}を空にした`);
      } else {
        const oneLine = a.replace(/\s+/g, " ").trim();
        details.push(`${label}「${oneLine.length > 40 ? `${oneLine.slice(0, 40)}…` : oneLine}」`);
      }
      continue;
    }
    const format = (value: string | null): string => {
      if (value === null) return "なし";
      switch (show) {
        case "status":
          return MAIN_ITEM_STATUS_LABEL[value as MainItemStatus] ?? value;
        case "kind":
          return MAIN_ITEM_KIND_LABEL[value as MainItemKind] ?? value;
        case "person":
          return names.get(value) ?? "（不明）";
        case "date":
          return formatShortDate(value);
      }
    };
    details.push(`${label} ${format(b)} → ${format(a)}`);
  }
  return details;
}

/**
 * main_history の 1 件を、誰がやったかにする。わからなければ null。
 * - changed_by があればその人（名前が読めなければ「（退出したメンバー）」）
 * - マージ依頼つきの記録は、そのマージ依頼の merged_by（null なら退会した人。マージ依頼が読めなければ不明）。
 *   依頼した人（created_by）が分かり、マージした人と違えば { requester, merger } にする
 *   （マージするのはいつも owner なので、マージした人だけではどの担当の依頼か読めないため）
 * - 手での記録（manual = true）で changed_by が null なのは、退会して消えた人
 * - それ以外（changed_by が無かった頃の古い記録など）は不明
 */
export function resolveChanger(
  record: Pick<DigestHistoryInput, "merge_request_id" | "manual" | "changed_by">,
  mergedByRequest: ReadonlyMap<string, string | null | undefined>,
  names: ReadonlyMap<string, string>,
  requestedByRequest: ReadonlyMap<string, string | null | undefined> = new Map(),
): Changer | null {
  const nameOf = (id: string): string => names.get(id) ?? LEFT_MEMBER_LABEL;
  const labelOf = (id: string | null): string => (id === null ? DELETED_USER_LABEL : nameOf(id));
  if (record.changed_by) return nameOf(record.changed_by);
  if (record.merge_request_id) {
    const mergedBy = mergedByRequest.get(record.merge_request_id);
    if (mergedBy === undefined) return null;
    const merger = labelOf(mergedBy);
    const requestedBy = requestedByRequest.get(record.merge_request_id);
    // 依頼した人が分からない（渡されない）・同じ人なら、マージした人だけ
    if (requestedBy === undefined) return merger;
    if (requestedBy !== null && requestedBy === mergedBy) return merger;
    const requester = labelOf(requestedBy);
    // 2 人とも退会したときなど、表記が同じになるなら 1 つにする
    if (requester === merger) return merger;
    return { requester, merger };
  }
  if (record.manual === true && record.changed_by === null) return DELETED_USER_LABEL;
  return null;
}

/**
 * 「Bob が」「Bob・Alice が」「Bob が出した反映のお願いを、Alice が反映」（だれもわからなければ空文字）。
 * 第8周 F8：前は「Bob のお願い（Alice が反映）」で、後ろの札「反映で」と続いて不自然な文になっていた。
 * 名前だけの人は続けて「・」でつなぎ、依頼つきのマージとは「、」で区切る
 */
export function describeChangers(changers: readonly Changer[]): string {
  const parts: string[] = [];
  let names: string[] = [];
  const flush = () => {
    if (names.length > 0) parts.push(`${names.join("・")} が`);
    names = [];
  };
  for (const c of changers) {
    if (typeof c === "string") {
      names.push(c);
    } else {
      flush();
      parts.push(`${c.requester} が出した反映のお願いを、${c.merger} が反映`);
    }
  }
  flush();
  return parts.join("、");
}

/** 変えた人を重ねないための鍵 */
function changerKey(c: Changer): string {
  return typeof c === "string" ? JSON.stringify([c]) : JSON.stringify([c.requester, c.merger]);
}

export function buildDigest(input: DigestInput): Digest {
  if (input.since === null) return { firstVisit: true };
  const sinceMicros = toMicros(input.since);
  // 前回の時刻が読めないときは、初めてと同じに扱う（全部を「新しい」と出さない）
  if (Number.isNaN(sinceMicros)) return { firstVisit: true };

  const names = new Map((input.profiles ?? []).map((p) => [p.id, p.display_name]));
  // 名前を読んでいない（profiles を渡さない）ときは、だれもが「退出したメンバー」に見えてしまうので「誰が」は出さない
  const knowsNames = input.profiles !== undefined;
  // merged_by を渡していないマージ依頼は入れない（不明として扱う）
  const mergedByRequest = new Map<string, string | null>();
  // created_by を渡していないマージ依頼は、マージした人だけ出す
  const requestedByRequest = new Map<string, string | null>();
  for (const r of input.mergeRequests) {
    if (r.merged_by !== undefined) mergedByRequest.set(r.id, r.merged_by);
    if (r.created_by !== undefined) requestedByRequest.set(r.id, r.created_by);
  }

  // main_history：前回より後の記録を、項目ごとにまとめる
  const historyByItem = new Map<string, DigestHistoryInput[]>();
  for (const h of input.history) {
    if (!h.main_item_id || !isAfter(h.created_at, sinceMicros)) continue;
    const list = historyByItem.get(h.main_item_id) ?? [];
    list.push(h);
    historyByItem.set(h.main_item_id, list);
  }

  const decided: ItemChange[] = [];
  const added: ItemChange[] = [];
  const updated: ItemChange[] = [];
  for (const item of input.mainItems) {
    const records = historyByItem.get(item.id);
    const isNew = isAfter(item.created_at, sinceMicros);
    const isUpdated = isAfter(item.updated_at, sinceMicros) || records !== undefined;
    if (!isNew && !isUpdated) continue;

    // 古い順に並べ、最初の before と最後の after を比べる（途中で行って戻った分は出さない）
    const sorted = [...(records ?? [])].sort((a, b) => toMicros(a.created_at) - toMicros(b.created_at));
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const histAt = last?.created_at;

    const change: ItemChange = {
      id: item.id,
      kind: item.kind,
      title: item.title,
      status: item.status,
      at: later(later(item.created_at, item.updated_at), histAt),
      viaMerge: sorted.some((h) => h.merge_request_id !== null),
      viaManual: sorted.some((h) => h.manual === true),
      details: !isNew && first && last ? describeChanges(first.before, last.after, names) : [],
      changedBy: knowsNames ? changersOf(sorted, mergedByRequest, requestedByRequest, names) : [],
    };
    if (isNew) {
      if (item.kind === "decision") decided.push(change);
      else added.push(change);
    } else {
      updated.push(change);
    }
  }

  // 前回より後の発言を、ブランチごとに件数と最後に話した人へまとめる
  // 発言者が退会して消えたときは user_id が null（migration 0012）
  const messagesByBranch = new Map<string, { count: number; lastAt: string; lastUserId: string | null }>();
  for (const m of input.messages ?? []) {
    if (!isAfter(m.created_at, sinceMicros)) continue;
    const prev = messagesByBranch.get(m.branch_id);
    if (!prev) {
      messagesByBranch.set(m.branch_id, { count: 1, lastAt: m.created_at, lastUserId: m.user_id });
    } else {
      prev.count += 1;
      if (toMicros(m.created_at) > toMicros(prev.lastAt)) {
        prev.lastAt = m.created_at;
        prev.lastUserId = m.user_id;
      }
    }
  }
  const messageSummary = (branchId: string): MessageSummary | null => {
    const s = messagesByBranch.get(branchId);
    if (!s) return null;
    const lastSpeaker = s.lastUserId === null ? DELETED_USER_LABEL :(names.get(s.lastUserId) ?? null);
    return { count: s.count, lastSpeaker };
  };

  const branchById = new Map(input.branches.map((b) => [b.id, b]));
  const merged: MergeRequestChange[] = [];
  const waiting: MergeRequestChange[] = [];
  /** マージ・マージ待ちの行に出たブランチ（「新しいブランチ」「新しい発言」には重ねて出さない） */
  const shownInMerge = new Set<string>();
  const mergeRow = (r: DigestMergeRequestInput, at: string): MergeRequestChange => {
    const b = branchById.get(r.branch_id);
    shownInMerge.add(r.branch_id);
    return {
      id: r.id,
      branchId: r.branch_id,
      branchTitle: b?.title ?? null,
      at,
      newBranch: b ? isAfter(b.created_at, sinceMicros) : false,
      messages: messageSummary(r.branch_id),
    };
  };
  for (const r of input.mergeRequests) {
    if (r.status === "merged" && r.merged_at && isAfter(r.merged_at, sinceMicros)) {
      merged.push(mergeRow(r, r.merged_at));
    } else if (r.status === "open") {
      const openedAt = r.opened_at ?? r.created_at;
      if (isAfter(openedAt, sinceMicros)) waiting.push(mergeRow(r, openedAt));
    }
  }

  const newBranches: BranchChange[] = [];
  const activeBranches: BranchChange[] = [];
  for (const b of input.branches) {
    if (shownInMerge.has(b.id)) continue;
    if (isAfter(b.created_at, sinceMicros)) {
      newBranches.push({ id: b.id, title: b.title, at: b.created_at, messages: messageSummary(b.id) });
    } else if (b.last_message_at && isAfter(b.last_message_at, sinceMicros)) {
      // 新しいブランチは上で出すので、ここは前回より前からあるブランチだけ
      activeBranches.push({ id: b.id, title: b.title, at: b.last_message_at, messages: messageSummary(b.id) });
    }
  }

  const lists = { decided, added, updated, merged, waiting, newBranches, activeBranches };
  for (const list of Object.values(lists)) list.sort(byAtDesc);

  const total = Object.values(lists).reduce((sum, list) => sum + list.length, 0);
  return { firstVisit: false, since: input.since, ...lists, total };
}

/** 古い順に並んだ記録から、やった人の名前を重ねずに並べる（わからない記録は飛ばす） */
function changersOf(
  sorted: readonly DigestHistoryInput[],
  mergedByRequest: ReadonlyMap<string, string | null>,
  requestedByRequest: ReadonlyMap<string, string | null>,
  names: ReadonlyMap<string, string>,
): Changer[] {
  const result: Changer[] = [];
  const seen = new Set<string>();
  for (const h of sorted) {
    const changer = resolveChanger(h, mergedByRequest, names, requestedByRequest);
    if (changer === null) continue;
    const key = changerKey(changer);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(changer);
  }
  return result;
}

/** 「3 件・最後は Bob」（件数が 0 なら空文字） */
export function describeMessages(summary: MessageSummary | null): string {
  if (!summary || summary.count === 0) return "";
  return summary.lastSpeaker ? `${summary.count} 件・最後は ${summary.lastSpeaker}` : `${summary.count} 件`;
}

/** 件数の見出しに使う順番とラベル */
export const DIGEST_SECTIONS = [
  { key: "decided", label: "決定" },
  { key: "added", label: "追加" },
  { key: "updated", label: "更新" },
  { key: "merged", label: "反映ずみ" },
  { key: "waiting", label: "確かめ待ち" },
  { key: "newBranches", label: "新しい話し合い" },
  { key: "activeBranches", label: "新しい発言" },
] as const;

export type DigestSectionKey = (typeof DIGEST_SECTIONS)[number]["key"];

/** 「決定 1・更新 2・反映ずみ 1・新しい話し合い 1」（0 件の種類は出さない。全部 0 なら空文字） */
export function summarizeDigest(digest: Digest): string {
  if (digest.firstVisit) return "";
  return DIGEST_SECTIONS.filter((s) => digest[s.key].length > 0)
    .map((s) => `${s.label} ${digest[s.key].length}`)
    .join("・");
}
