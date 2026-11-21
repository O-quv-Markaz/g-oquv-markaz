"use client";

import { CalendarClock, DoorOpen, UserRound } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { UserAvatar } from "@/components/layout/UserAvatar";
import { ProgressBar } from "@/components/ui/motion";
import { Link } from "@/i18n/navigation";
import { capacityState } from "@/lib/capacity";
import type { GroupView } from "@/lib/queries";
import { scheduleSummary } from "@/lib/weekday";
import { cn } from "@/lib/utils";
import { LevelBadge, StatusBadge, levelColor } from "./common";

export function GroupCard({ g, className }: { g: GroupView; className?: string }) {
  const t = useTranslations("admin.groupsPage");
  const locale = useLocale();
  const cap = capacityState(g.activeCount, g.capacity);
  const c = levelColor[g.level ?? ""] ?? levelColor.C1!;
  return (
    <Link href={`/admin/groups/${g.id}`} data-testid="group-card" className={cn("card group flex h-full flex-col gap-3 overflow-hidden p-5 transition-all hover:-translate-y-1 hover:shadow-lift", className)}>
      <span className="absolute inset-x-0 top-0 h-1.5" style={{ background: c.bar }} aria-hidden />
      <div className="flex items-start justify-between gap-2 pt-1">
        <div className="min-w-0">
          <h3 className="truncate font-display text-xl font-semibold">{g.name}</h3>
          <div className="mt-1 flex flex-wrap items-center gap-1.5"><LevelBadge level={g.level} /><StatusBadge status={g.status} /></div>
        </div>
      </div>
      <div className="space-y-1.5 text-sm text-muted">
        <p className="flex items-center gap-2">
          {g.teacher ? <UserAvatar name={g.teacher.fullName} url={g.teacher.avatarUrl} size={22} /> : <UserRound className="h-4 w-4" />}
          <span className="truncate">{g.teacher?.fullName ?? t("noTeacher")}</span>
        </p>
        <p className="flex items-start gap-2"><CalendarClock className="mt-0.5 h-4 w-4 shrink-0" /><span>{g.schedule.length ? scheduleSummary(locale, g.schedule) : t("noSchedule")}</span></p>
        {g.room && <p className="flex items-center gap-2"><DoorOpen className="h-4 w-4" />{g.room}</p>}
      </div>
      <div className="mt-auto pt-1">
        <div className="mb-1.5 flex items-center justify-between text-sm font-semibold">
          <span>{t("students", { count: g.activeCount, capacity: g.capacity })}</span>
          <span className={cn("text-xs", cap.over ? "text-pink" : cap.full ? "text-coral" : "text-muted")}>{cap.full ? t("full") : t("free", { n: cap.free })}</span>
        </div>
        <ProgressBar value={cap.pct} color={cap.over ? "rgb(var(--pink))" : cap.full ? "rgb(var(--coral))" : c.bar} className="h-2.5" />
      </div>
    </Link>
  );
}
