"use client";

// ブランチのメッセージを読み込み、Realtime で新着を受け取り、送信もするフック。
// - 一覧は古い順。id で重複を除く（自分の送信分と Realtime の通知が重なっても 1 件にする）
// - 購読が SUBSCRIBED になってから一覧を読み直してマージし、購読前の取りこぼしを防ぐ
// - 知らない発言者の表示名は profiles から取りに行く
//   （発言者が null = 退会したユーザー。profile が見えない = プロジェクトを抜けた人。この 2 つは言い分ける）
// - 画面を離れたら購読を外す
// - 開いたときと、開いている間にほかの人の発言が届いたときに、読んだ印を付ける（一覧の「新しい発言 n 件」が 0 に戻る）
// - AI セッションから書かれた発言（agent_token_id あり）は、トークンの名前を agent_tokens から取りに行く

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { toJapaneseError } from "@/lib/supabase/hooks";
import type { Message } from "@/lib/types/database";
import { markBranchRead } from "./branchRead";

type LoadState = "loading" | "ready" | "error";

// 時刻は文字列でなく数値で比べる（PostgREST と Realtime で書式が違っても並びが崩れないように）
function compareMessages(a: Message, b: Message): number {
  const diff = Date.parse(a.created_at) - Date.parse(b.created_at);
  if (diff !== 0 && !Number.isNaN(diff)) return diff;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** 既存の一覧に新しい行を id で重複なく足し、古い順に並べ直す */
function mergeMessages(current: Message[], incoming: Message[]): Message[] {
  if (incoming.length === 0) return current;
  const byId = new Map(current.map((m) => [m.id, m]));
  let changed = false;
  for (const m of incoming) {
    if (!byId.has(m.id)) {
      byId.set(m.id, m);
      changed = true;
    }
  }
  if (!changed) return current;
  return Array.from(byId.values()).sort(compareMessages);
}

/** 送信を待っている仮の発言の id の頭 */
export const PENDING_ID_PREFIX = "pending-";

/** 一覧のうち、自分でない人の最後の発言の id（無ければ null） */
function lastOtherMessageId(messages: Message[], myUserId: string | null): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].user_id !== myUserId) return messages[i].id;
  }
  return null;
}

export function useBranchMessages(branchId: string, enabled: boolean, myUserId: string | null = null) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  // すでに取りに行った発言者（二重に取りに行かない）
  const requestedUserIds = useRef<Set<string>>(new Set());
  // AI セッションのトークンの名前（id → 名前）
  const [agentNames, setAgentNames] = useState<Record<string, string>>({});
  const requestedAgentIds = useRef<Set<string>>(new Set());

  const ensureAgentNames = useCallback(async (tokenIds: string[]) => {
    const missing = Array.from(new Set(tokenIds)).filter((id) => !requestedAgentIds.current.has(id));
    if (missing.length === 0) return;
    missing.forEach((id) => requestedAgentIds.current.add(id));
    const supabase = createClient();
    // ハッシュの列は読めないので、列を選んで読む
    const { data, error } = await supabase.from("agent_tokens").select("id, name").in("id", missing);
    if (error) {
      missing.forEach((id) => requestedAgentIds.current.delete(id));
      return;
    }
    setAgentNames((prev) => {
      const next = { ...prev };
      for (const t of data ?? []) next[t.id] = t.name;
      return next;
    });
  }, []);

  const ensureNames = useCallback(async (userIds: string[]) => {
    const missing = Array.from(new Set(userIds)).filter((id) => !requestedUserIds.current.has(id));
    if (missing.length === 0) return;
    missing.forEach((id) => requestedUserIds.current.add(id));
    const supabase = createClient();
    const { data, error } = await supabase.from("profiles").select("id, display_name").in("id", missing);
    if (error) {
      // 次の機会にもう一度取りに行けるようにする
      missing.forEach((id) => requestedUserIds.current.delete(id));
      return;
    }
    setNames((prev) => {
      const next = { ...prev };
      for (const p of data ?? []) next[p.id] = p.display_name;
      // プロジェクトを抜けた人の profile は RLS で見えないので、返らなかった人は退出扱いにする
      for (const id of missing) if (!(id in next)) next[id] = "（退出したメンバー）";
      return next;
    });
  }, []);

  const addMessages = useCallback(
    (incoming: Message[]) => {
      setMessages((prev) => mergeMessages(prev, incoming));
      // 発言者が null（退会したユーザー）の発言は名前を取りに行かない
      void ensureNames(incoming.flatMap((m) => (m.user_id ? [m.user_id] : [])));
      void ensureAgentNames(incoming.flatMap((m) => (m.agent_token_id ? [m.agent_token_id] : [])));
    },
    [ensureNames, ensureAgentNames],
  );

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const supabase = createClient();

    const loadAll = async () => {
      const { data, error } = await supabase
        .from("messages")
        .select("*")
        .eq("branch_id", branchId)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true });
      if (!active) return;
      if (error) {
        setLoadError(toJapaneseError(error));
        setLoadState((s) => (s === "ready" ? s : "error"));
        return;
      }
      setLoadError(null);
      setLoadState("ready");
      addMessages(data ?? []);
    };

    // 名前が重ならないようにする（開発時の StrictMode で 2 回つないでもぶつからない）
    const channel = supabase
      .channel(`branch-messages:${branchId}:${Math.random().toString(36).slice(2)}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `branch_id=eq.${branchId}` },
        (payload) => {
          if (!active) return;
          addMessages([payload.new as Message]);
        },
      )
      .subscribe((status) => {
        // 購読がつながった（つなぎ直した）ら一覧を読み直して、その間の取りこぼしを埋める
        if (status === "SUBSCRIBED") void loadAll();
      });

    // 購読がつながらなくても一覧は見えるように、先に一度読む
    void loadAll();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [branchId, enabled, addMessages]);

  // 読んだ印：一覧が読めた（開いた）ときと、ほかの人の発言が増えたとき。自分の発言は数えないので、送っただけでは付け直さない
  const lastOtherId = lastOtherMessageId(messages, myUserId);
  useEffect(() => {
    if (!enabled || !myUserId || loadState !== "ready") return;
    markBranchRead(branchId);
  }, [branchId, enabled, myUserId, loadState, lastOtherId]);

  /**
   * 送信する。送信を待たずに、仮の発言（id が「pending-」で始まる）を一覧に先に出す。
   * 返った行で仮の発言を置き換える（あとで Realtime で同じ行が来ても id で無視される）。
   * 失敗したら仮の発言を消して、日本語のエラーを投げる
   */
  const send = useCallback(
    async (body: string): Promise<void> => {
      const pendingId = `${PENDING_ID_PREFIX}${Date.now()}-${Math.random().toString(36).slice(2)}`;
      setMessages((prev) => [
        ...prev,
        {
          id: pendingId,
          branch_id: branchId,
          user_id: myUserId,
          body,
          created_at: new Date().toISOString(),
          agent_token_id: null,
        },
      ]);
      const removePending = () => setMessages((prev) => prev.filter((m) => m.id !== pendingId));
      const supabase = createClient();
      const { data, error } = await supabase
        .from("messages")
        .insert({ branch_id: branchId, body })
        .select()
        .single()
        .then(
          (res) => res,
          () => ({ data: null, error: { message: "Failed to fetch" } }),
        );
      removePending();
      if (error || !data) throw new Error(toJapaneseError(error));
      addMessages([data]);
    },
    [branchId, myUserId, addMessages],
  );

  return { messages, names, agentNames, loadState, loadError, send };
}
