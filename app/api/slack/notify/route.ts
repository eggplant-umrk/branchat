import { handleSlackNotify, type SlackMergeRequestInfo } from "@/lib/slack/handler";
import { readSlackWebhookUrl } from "@/lib/slack/notify";
import { createClient } from "@/lib/supabase/server";

// POST /api/slack/notify { mergeRequestId, event: "opened" | "merged" } → { sent, reason? }
// 反映のお願いの画面が「確かめてもらう」「反映する」に成功したあとに呼ぶ（結果は待たない）。
// Webhook の URL（SLACK_WEBHOOK_URL）はサーバーの環境変数だけにあり、ブラウザには出ない。
// 反映のお願いは、ログイン中の人の権限（RLS）で読み直してから送る。
export async function POST(request: Request) {
  const webhookUrl = readSlackWebhookUrl();
  if (!webhookUrl) {
    return Response.json({ sent: false, reason: "not_configured" }, { headers: { "Cache-Control": "no-store" } });
  }
  let supabase: Awaited<ReturnType<typeof createClient>>;
  try {
    supabase = await createClient();
  } catch {
    return Response.json({ sent: false, reason: "not_configured" }, { headers: { "Cache-Control": "no-store" } });
  }
  const origin = process.env.SLACK_LINK_ORIGIN?.trim() || new URL(request.url).origin;

  return handleSlackNotify(request, {
    webhookUrl,
    origin,
    getUser: async () => {
      const { data } = await supabase.auth.getUser();
      const user = data.user;
      if (!user) return null;
      const { data: profile } = await supabase.from("profiles").select("display_name").eq("id", user.id).maybeSingle();
      return { id: user.id, displayName: profile?.display_name ?? "" };
    },
    load: async (id): Promise<SlackMergeRequestInfo | null> => {
      const { data: req } = await supabase
        .from("merge_requests")
        .select("id, status, opened_at, merged_at, merged_by, branch_id")
        .eq("id", id)
        .maybeSingle();
      if (!req) return null;
      const { data: branch } = await supabase
        .from("branches")
        .select("id, title, project_id")
        .eq("id", req.branch_id)
        .maybeSingle();
      if (!branch) return null;
      const { data: project } = await supabase
        .from("projects")
        .select("id, name, is_demo")
        .eq("id", branch.project_id)
        .maybeSingle();
      if (!project) return null;
      const { data: rows } = await supabase
        .from("merge_request_items")
        .select("id, op, title, target_main_item_id")
        .eq("merge_request_id", id)
        .order("id");
      const items = rows ?? [];
      // 「変える」「終える」で題名が空の行は、もとの決まったことの題名を使う
      const targetIds = [
        ...new Set(items.map((r) => r.target_main_item_id).filter((v): v is string => typeof v === "string")),
      ];
      const titles = new Map<string, string>();
      if (targetIds.length > 0) {
        const { data: targets } = await supabase.from("main_items").select("id, title").in("id", targetIds);
        for (const t of targets ?? []) titles.set(t.id, t.title);
      }
      return {
        id: req.id,
        status: req.status,
        openedAt: req.opened_at,
        mergedAt: req.merged_at,
        mergedBy: req.merged_by,
        branchId: branch.id,
        branchTitle: branch.title,
        projectId: project.id,
        projectName: project.name,
        isDemo: project.is_demo,
        items: items.map((r) => ({
          op: r.op,
          title: r.title?.trim() || (r.target_main_item_id ? (titles.get(r.target_main_item_id) ?? "") : ""),
        })),
      };
    },
  });
}
