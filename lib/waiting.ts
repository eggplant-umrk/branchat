// 自分待ちの一覧（どれが自分の判断待ちかを、待たせている順に並べる）
// どれも純粋な関数。今の時刻は引数 now で受け取る（テストで時刻を固定できるように）。
//
// 一覧に入るもの
// - 自分の番の（ball_holder_id が自分）未完了の main 項目 → 「決める」（やることは「項目を見る」）
// - 自分が担当（assignee_id が自分）の、未完了の「やること」 → 「項目を見る」（第8周 H1。番の人も自分なら 1 行）
// - 自分が owner のプロジェクトで、open（レビュー待ち）のマージ依頼 → 「マージする」
// - 自分が出した open のマージ依頼で、作ったあとに決まったことの項目が先に変わったもの → 「確かめる」（第8周 H1）
//   判定は反映のお願いの画面のぶつかりの知らせと同じ DB の関数 merge_request_changed_since（1 行でもあれば）。
//   owner は、だれが出したものでも「反映する」の行に印だけ付ける（2 行にしない。第9周 K2）
// 待たせている時間の起点
// - main 項目：created_at（作られた時刻）。渡されなければ updated_at
//   （第3周の確かめで、見直し日を延ばすと updated_at が進んで待たせた日数が 0 に戻り、一覧の下に沈んだため。
//    途中で番が回ってきた項目は実際より長く見えるが、0 に戻るよりは害が小さいと判断した）
// - マージ依頼：open になった時刻（merge_requests.opened_at）。無ければ（古い行・渡さないとき）作られた時刻（created_at）
// ブランチの印（第4周 K）
// - main 項目から切ったブランチ（branches.parent_main_item_id がその項目）があれば、行に
//   「ブランチあり（最後の発言 ○日前）」と、いちばん新しいブランチへのリンクを出す
//   （ブランチを切って担当に振ったのに、翌朝も同じ行に見えてしまうため）

import type { Branch, MainItem, MainItemKind, MergeRequest } from "@/lib/types/database";
import { isDueOverdue, isReviewOverdue, jstToday } from "./stale";

const DAY_MS = 24 * 60 * 60 * 1000;

type ItemLike = Pick<
  MainItem,
  | "id"
  | "project_id"
  | "kind"
  | "title"
  | "status"
  | "ball_holder_id"
  | "next_review_date"
  | "due_date"
  | "updated_at"
> &
  /** assignee_id（担当）は、担当のやることを数えるのに使う（渡さなければ番の人だけで数える） */
  Partial<Pick<MainItem, "created_at" | "assignee_id">>;

type MergeRequestLike = Pick<MergeRequest, "id" | "branch_id" | "status" | "created_at"> &
  /** open になった時刻（opened_at）。無ければ created_at を使う。created_by は出した人（先に変わった行に使う） */
  Partial<Pick<MergeRequest, "opened_at" | "created_by">>;

/** parent_main_item_id・created_at・last_message_at・state は「ブランチあり」の印に使う（渡さなければ印は出ない） */
type BranchLike = Pick<Branch, "id" | "project_id" | "title"> &
  Partial<Pick<Branch, "parent_main_item_id" | "created_at" | "last_message_at" | "state">>;

/** 「ブランチあり」に数えるブランチの状態（まだ動いているもの。マージ済み・クローズは数えない） */
const ITEM_BRANCH_STATES: ReadonlySet<Branch["state"]> = new Set(["discussing", "merge_pending", "stale"]);

/** main 項目から切ったブランチのまとめ（自分待ちの行に「ブランチあり（最後の発言 ○日前）」と出すため） */
export type ItemBranchInfo = {
  /** 切ったブランチの本数 */
  count: number;
  /** いちばん新しい（最後に作られた）ブランチ */
  latestBranchId: string;
  latestBranchTitle: string;
  /** いちばん新しいブランチの画面の URL */
  latestBranchHref: string;
  /** 切ったブランチ全部の中で、最後の発言の時刻。まだ発言が無ければ null */
  lastMessageAt: string | null;
  /** 最後の発言が何日前か（日本時間の暦の日付の差。同じ日なら 0）。発言が無ければ null */
  lastMessageDaysAgo: number | null;
};

export type WaitingAction = "decide" | "merge" | "recheck";

export const WAITING_ACTION_LABEL: Record<WaitingAction, string> = {
  decide: "決める",
  merge: "反映する",
  recheck: "確かめる",
};

/**
 * 一覧の見出しの下の一言（words で言い換える。第8周 G1 が足し、H1 で数えるものに合わせて言い直した）。
 * 第8周 H2：3 つを並べると長くて 2 行にまたがり読み流されたので短くした。何の行かは行ごとの札に任せる
 */
export const WAITING_HINT = "あなたが動く番のもの";

/** 先に変わった反映のお願いの行に付ける印（反映のお願いの画面の知らせの見出しと同じ。words で言い換える） */
export const CHANGED_SINCE_MARK = "決まったことが先に変わっています";

/**
 * 一覧の行のボタンの文言（決定・保留は「決める」、反映のお願いは「反映する」）。
 * 種類が「やること」の項目は、押すと項目の画面へ移るだけなので「項目を見る」
 * （第8周 H2：前の「済んだ」は、押すと完了になったつもりになった。完了にするのは項目の画面の「すぐできること」で）
 */
export function waitingActionLabel(entry: Pick<WaitingEntry, "action" | "itemKind">): string {
  if (entry.action === "decide" && entry.itemKind === "task") return "項目を見る";
  return WAITING_ACTION_LABEL[entry.action];
}

export type WaitingEntry = {
  /** 一覧の中で重ならないキー（"item:<id>" か "merge:<id>"） */
  key: string;
  type: "main_item" | "merge_request";
  /** main 項目の id か、マージ依頼の id */
  id: string;
  title: string;
  /** main 項目の種類（マージ依頼は null） */
  itemKind: MainItemKind | null;
  /** マージ依頼のブランチの id（main 項目は null） */
  branchId: string | null;
  /** マージ依頼のブランチの題名（人が書いた文。main 項目は null）。画面の題名は waitingTitle で作る */
  branchTitle?: string | null;
  action: WaitingAction;
  /** 待たせ始めた時刻（ISO 文字列） */
  since: string;
  /** 待たせている日数（切り捨て。時刻が読めなければ 0） */
  waitingDays: number;
  /** 見直し日を過ぎている（main 項目だけ） */
  reviewOverdue: boolean;
  /** 期限を過ぎている（main 項目だけ） */
  dueOverdue: boolean;
  /** 開く先の URL */
  href: string;
  /** その項目から切ったブランチ（main 項目だけ。無ければ null） */
  branch: ItemBranchInfo | null;
  /** 作ったあとに決まったことが先に変わっている（反映のお願いだけ） */
  changedSince?: boolean;
};

export type WaitingInput = {
  projectId: string;
  /** ログイン中のユーザー */
  userId: string;
  /** このプロジェクトの owner か */
  isOwner: boolean;
  mainItems: readonly ItemLike[];
  mergeRequests: readonly MergeRequestLike[];
  /** マージ依頼の題名とプロジェクトの確認に使う */
  branches: readonly BranchLike[];
  /**
   * 自分が出した（owner なら、だれが出したものでも）マージ依頼の id → 作ったあとに対象の項目が先に変わった、いちばん早い時刻
   * （merge_request_changed_since が 1 行以上返したものだけ入れる）。渡さなければ数えない
   */
  changedSinceByRequest?: ReadonlyMap<string, string>;
};

function toTime(iso: string): number {
  return new Date(iso).getTime();
}

/** since から now までの日数（切り捨て、0 未満にはしない。時刻が読めなければ 0） */
export function waitingDaysSince(since: string, now: Date): number {
  const at = toTime(since);
  if (Number.isNaN(at)) return 0;
  return Math.max(0, Math.floor((now.getTime() - at) / DAY_MS));
}

/**
 * since が日本時間の暦で何日前か（日付の差。同じ日なら 0、0 未満にはしない。時刻が読めなければ 0）。
 * 「最後の発言 ○日前」に使う（経過時間で数えると、昨夜 23 時の発言が今朝 1 時には「今日」になってしまうため）
 */
export function jstCalendarDaysSince(since: string, now: Date): number {
  const at = new Date(since);
  if (Number.isNaN(at.getTime()) || Number.isNaN(now.getTime())) return 0;
  const diff = (Date.parse(jstToday(now)) - Date.parse(jstToday(at))) / DAY_MS;
  return Math.max(0, Math.round(diff));
}

/** 画面に出す「どれくらい待たせているか」 */
export function formatWaitingDays(days: number): string {
  return days <= 0 ? "1日未満" : `${days}日`;
}

/**
 * 行に出す、番が来てからの長さ。期限・見直し日を過ぎたものだけ「10日待たせています」、
 * それ以外（期限がまだ先・期限が無い）は責めない言い方の「番が来て 10日」（受け入れ第4回、PTA の人）
 */
export function describeWaiting(entry: Pick<WaitingEntry, "waitingDays" | "dueOverdue" | "reviewOverdue">): string {
  if (entry.dueOverdue || entry.reviewOverdue) return `${formatWaitingDays(entry.waitingDays)}待たせています`;
  return entry.waitingDays <= 0 ? "番が来たばかり" : `番が来て ${entry.waitingDays}日`;
}

/** 「最後の発言 3日前」の「3日前」の部分（0 日なら「今日」） */
export function formatDaysAgo(days: number): string {
  return days <= 0 ? "今日" : `${days}日前`;
}

/** 行に出す「話し合いあり（最後の発言 3日前）」。発言がまだ無ければ「話し合いあり（まだ発言なし）」 */
export function describeItemBranch(info: ItemBranchInfo): string {
  const count = info.count > 1 ? ` ${info.count} 件` : "";
  const last =
    info.lastMessageDaysAgo === null ? "まだ発言なし" : `最後の発言 ${formatDaysAgo(info.lastMessageDaysAgo)}`;
  return `話し合いあり${count}（${last}）`;
}

/**
 * main 項目ごとに、そこから切ったブランチ（parent_main_item_id がその項目）をまとめる。
 * ほかのプロジェクトのブランチと、議論中・マージ待ち・放置でないブランチ（マージ済み・クローズ）は入れない。いちばん新しいブランチは created_at がいちばん新しいもの
 * （created_at が読めないものは後回し。同じなら id の順）
 */
export function summarizeItemBranches(
  projectId: string,
  branches: readonly BranchLike[],
  now: Date,
): Map<string, ItemBranchInfo> {
  const grouped = new Map<string, BranchLike[]>();
  for (const b of branches) {
    if (b.project_id !== projectId || !b.parent_main_item_id) continue;
    // 議論中・マージ待ち・放置のブランチだけ数える（state を渡さないものも数えない）
    if (!b.state || !ITEM_BRANCH_STATES.has(b.state)) continue;
    const list = grouped.get(b.parent_main_item_id) ?? [];
    list.push(b);
    grouped.set(b.parent_main_item_id, list);
  }

  const result = new Map<string, ItemBranchInfo>();
  for (const [itemId, list] of grouped) {
    let latest = list[0];
    let lastMessageAt: string | null = null;
    for (const b of list) {
      if (isNewer(b.created_at, latest.created_at) || (sameTime(b.created_at, latest.created_at) && b.id > latest.id)) {
        latest = b;
      }
      if (b.last_message_at && !Number.isNaN(toTime(b.last_message_at))) {
        if (lastMessageAt === null || toTime(b.last_message_at) > toTime(lastMessageAt)) lastMessageAt = b.last_message_at;
      }
    }
    result.set(itemId, {
      count: list.length,
      latestBranchId: latest.id,
      latestBranchTitle: latest.title,
      latestBranchHref: `/projects/${projectId}/branches/${latest.id}`,
      lastMessageAt,
      lastMessageDaysAgo: lastMessageAt === null ? null : jstCalendarDaysSince(lastMessageAt, now),
    });
  }
  return result;
}

/** a が b より新しいか（読めない時刻はいちばん古いものとして扱う） */
function isNewer(a: string | undefined, b: string | undefined): boolean {
  const ta = a ? toTime(a) : Number.NaN;
  const tb = b ? toTime(b) : Number.NaN;
  if (Number.isNaN(ta)) return false;
  if (Number.isNaN(tb)) return true;
  return ta > tb;
}

function sameTime(a: string | undefined, b: string | undefined): boolean {
  return !isNewer(a, b) && !isNewer(b, a);
}

/** 自分待ちの一覧を作り、待たせている時間の長い順（起点が古い順）に並べる */
export function buildWaitingList(input: WaitingInput, now: Date): WaitingEntry[] {
  const { projectId, userId, isOwner } = input;
  const entries: WaitingEntry[] = [];
  const branchesByItem = summarizeItemBranches(projectId, input.branches, now);

  for (const item of input.mainItems) {
    if (item.project_id !== projectId) continue;
    if (item.status !== "open") continue;
    // 番の人が自分か、担当が自分の「やること」（両方自分でも 1 行）
    const myTurn = item.ball_holder_id === userId;
    const myTask = item.kind === "task" && item.assignee_id === userId;
    if (!myTurn && !myTask) continue;
    if (entries.some((e) => e.key === `item:${item.id}`)) continue;
    entries.push({
      key: `item:${item.id}`,
      type: "main_item",
      id: item.id,
      title: item.title,
      itemKind: item.kind,
      branchId: null,
      action: "decide",
      since: item.created_at ?? item.updated_at,
      waitingDays: waitingDaysSince(item.created_at ?? item.updated_at, now),
      reviewOverdue: isReviewOverdue(item, now),
      dueOverdue: isDueOverdue(item, now),
      href: `/projects/${projectId}/items/${item.id}`,
      branch: branchesByItem.get(item.id) ?? null,
    });
  }

  const changedSince = input.changedSinceByRequest ?? new Map<string, string>();
  const branchById = new Map(input.branches.map((b) => [b.id, b]));
  const seenRequests = new Set<string>();
  for (const request of input.mergeRequests) {
    if (request.status !== "open") continue;
    if (seenRequests.has(request.id)) continue;
    const branch = branchById.get(request.branch_id);
    // ほかのプロジェクトのマージ依頼は入れない（ブランチが分からないものも入れない）
    if (!branch || branch.project_id !== projectId) continue;
    const changedAt = isOwner || request.created_by === userId ? changedSince.get(request.id) : undefined;
    if (isOwner) {
      seenRequests.add(request.id);
      const since = request.opened_at ?? request.created_at;
      entries.push({
        key: `merge:${request.id}`,
        type: "merge_request",
        id: request.id,
        title: `「${branch.title}」${MERGE_TITLE_SUFFIX}`,
        itemKind: null,
        branchId: branch.id,
        branchTitle: branch.title,
        action: "merge",
        since,
        waitingDays: waitingDaysSince(since, now),
        reviewOverdue: false,
        dueOverdue: false,
        href: `/projects/${projectId}/branches/${branch.id}/merge`,
        branch: null,
        // 先に変わったものは、この行に印だけ付ける（行・並び・ボタンは今のまま）
        ...(changedAt !== undefined ? { changedSince: true } : {}),
      });
    } else if (changedAt !== undefined) {
      // 出した人の番：先に変わった中身を確かめる（待たせ始めは、先に変わった時刻）
      seenRequests.add(request.id);
      entries.push({
        key: `merge:${request.id}`,
        type: "merge_request",
        id: request.id,
        title: `「${branch.title}」${MERGE_TITLE_SUFFIX}`,
        itemKind: null,
        branchId: branch.id,
        branchTitle: branch.title,
        action: "recheck",
        since: changedAt,
        waitingDays: waitingDaysSince(changedAt, now),
        reviewOverdue: false,
        dueOverdue: false,
        href: `/projects/${projectId}/branches/${branch.id}/merge`,
        branch: null,
        changedSince: true,
      });
    }
  }

  return entries.sort(compareByWaiting);
}

/** 反映のお願いの行の題名の、題名の外側の言葉 */
const MERGE_TITLE_SUFFIX = "の反映のお願い";

/**
 * 画面に出す行の題名。反映のお願いは「「話し合いの題名」の反映のお願い」で、
 * 題名（人が書いた文）は言い換えず、外側の「の反映のお願い」だけを words で言い換える
 * （エンジニアモードで「「…」の PR」）。main 項目は題名のまま
 */
export function waitingTitle(
  entry: Pick<WaitingEntry, "type" | "title" | "branchTitle">,
  words: (text: string) => string = (s) => s,
): string {
  if (entry.type === "merge_request" && typeof entry.branchTitle === "string") {
    return `「${entry.branchTitle}」${words(MERGE_TITLE_SUFFIX)}`;
  }
  return entry.title;
}

/** 起点が古いほど前。時刻が読めないものは最後。同じなら題名、さらに同じならキーの順 */
function compareByWaiting(a: WaitingEntry, b: WaitingEntry): number {
  const ta = toTime(a.since);
  const tb = toTime(b.since);
  const aBad = Number.isNaN(ta);
  const bBad = Number.isNaN(tb);
  if (aBad !== bBad) return aBad ? 1 : -1;
  if (!aBad && ta !== tb) return ta - tb;
  return a.title.localeCompare(b.title, "ja") || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
}

/** 見直し日か期限を過ぎているものの件数 */
export function countOverdue(entries: readonly WaitingEntry[]): number {
  return entries.filter((e) => e.reviewOverdue || e.dueOverdue).length;
}
