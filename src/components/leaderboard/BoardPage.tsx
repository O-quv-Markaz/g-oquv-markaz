import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { loadBoard, type BoardScope } from "@/lib/leaderboard";
import { getNow } from "@/lib/now";
import { can } from "@/lib/permissions";
import type { CurrentUser } from "@/lib/session";
import { db } from "@/lib/db";
import type { LeaderboardPeriod } from "@/lib/xp-core";
import { LeaderboardView } from "./LeaderboardView";
import { notFound } from "next/navigation";

type SP = { period?: string; scope?: string; group?: string };

/** Shared by /leaderboard (students) and /admin/leaderboard (staff). Every read goes through loadBoard(), which authorizes. */
export async function BoardPage({ user, sp, basePath }: { user: CurrentUser; sp: SP; basePath: string }) {
  const t = await getTranslations("lb");
  const period: LeaderboardPeriod = sp.period === "month" || sp.period === "all" ? sp.period : "week";
  const canCenter = can(user, "leaderboard:center");
  const explicit = sp.scope === "center" || sp.scope === "group";
  let scope: BoardScope = canCenter && (sp.scope === "center" || (!explicit && user.role === "ADMIN")) ? "center" : "group";
  let board = await loadBoard(user, { period, scope, groupId: sp.group }, getNow());
  // a student without an active group simply sees the whole-center board
  if (board && scope === "group" && board.groups.length === 0 && canCenter && !explicit) { scope = "center"; board = await loadBoard(user, { period, scope, groupId: null }, getNow()); }
  if (!board) notFound();
  const me = user.role === "STUDENT" ? await db.user.findUnique({ where: { id: user.id }, select: { leaderboardVisible: true } }) : null;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={t("title")} subtitle={user.role === "STUDENT" ? t("subtitle") : t("staffSubtitle")} />
      <LeaderboardView board={board} basePath={basePath} canCenter={canCenter} myPrivate={me ? !me.leaderboardVisible : false} />
    </div>
  );
}
