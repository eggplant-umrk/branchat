"use client";

import { InviteMemberForm } from "@/components/projects/InviteMemberForm";
import { formatDateTime } from "@/components/merge/shared";
import { useDemoRoleNames } from "@/components/demo/useDemoRoleNames";
import { useWords } from "@/lib/useWords";
import type { MemberWithProfile, ProjectEventView } from "./useProjectData";

type Props = {
  projectId: string;
  userId: string;
  members: MemberWithProfile[];
  isOwner: boolean;
  onAdded: () => void;
  /** プロジェクトの出来事（owner の自動の付け替えなど。担当L） */
  events?: ProjectEventView[];
};

/** 出来事を 1 行の文にする（user_id が null = その人が退会した、名前が読めない = プロジェクトを抜けた） */
function describeEvent(e: ProjectEventView): string {
  const who = e.user_id === null ? "（退会したユーザー）" : (e.userName ?? "（退出したメンバー）");
  if (e.kind === "owner_promoted") {
    return `前の owner が退会したため、いちばん前から入っていた ${who} が自動で owner になりました。`;
  }
  return "プロジェクトの出来事";
}

export function MembersPanel({ projectId, userId, members, isOwner, onAdded, events = [] }: Props) {
  // 営業・PTA のデモでは、表示名がもう役割の名前（PM・営業など）なので、右側には役割の中身を出す（名前が重ならないように。第8周）。
  // ふつうのアカウントは「管理する人／メンバー」のまま
  const demoRoles = useDemoRoleNames();
  const t = useWords();
  const roleLabel = (role: string) =>
    demoRoles
      ? t(role === "owner" ? "確かめて反映する人" : "反映のお願いを出す人")
      : role === "owner"
        ? "管理する人"
        : "メンバー";
  return (
    <section aria-labelledby="members-heading" className="rounded-lg border border-slate-200 bg-white">
      <h2
        id="members-heading"
        className="border-b border-slate-200 px-4 py-2 text-sm font-semibold text-slate-900"
      >
        メンバー
        <span className="ml-2 font-normal text-slate-500">{members.length} 人</span>
      </h2>
      {members.length === 0 ? (
        <p className="px-4 py-3 text-sm text-slate-500">メンバーがいません。</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {members.map((m) => (
            <li key={m.user_id} className="flex items-center justify-between px-4 py-2 text-sm">
              <span className="text-slate-900">
                {m.display_name}
                {m.user_id === userId && <span className="ml-1 text-slate-500">（自分）</span>}
              </span>
              <span className="text-xs text-slate-500">
                {roleLabel(m.role)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {events.length > 0 && (
        <div className="border-t border-slate-200 px-4 py-3">
          <h3 className="text-xs font-semibold text-slate-500">メンバーの出来事</h3>
          <ul className="mt-1 space-y-1">
            {events.map((e) => (
              <li key={e.id} className="text-sm text-slate-900">
                <span className="mr-2 text-xs text-slate-500">{formatDateTime(e.created_at)}</span>
                {describeEvent(e)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {isOwner && (
        <div className="border-t border-slate-200 px-4 py-3">
          <InviteMemberForm projectId={projectId} onAdded={onAdded} />
        </div>
      )}
    </section>
  );
}
