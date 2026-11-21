"use client";

import { CalendarClock, DoorOpen, Users } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { LevelBadge } from "@/components/admin/common";
import { UserAvatar } from "@/components/layout/UserAvatar";
import { ClayTile } from "@/components/ui/ClayIcon";
import { scheduleSummary } from "@/lib/weekday";

export interface MyGroup {
  id: string; name: string; level: string | null; room: string | null;
  teacher: { id: string; fullName: string; avatarUrl: string | null; bio: string | null } | null;
  schedule: { weekday: number; startTime: string; endTime: string }[];
  classmates?: number;
}

/** Read-only card for a student's own group, teacher and schedule. */
export function MyGroupCard({ group, showBio }: { group: MyGroup; showBio?: boolean }) {
  const t = useTranslations("my");
  const locale = useLocale();
  return (
    <div className="card h-full p-6" data-testid="my-group">
      <div className="flex items-center gap-3">
        <ClayTile tone={5} size={52}><Users className="h-6 w-6" strokeWidth={2.3} /></ClayTile>
        <div className="min-w-0"><p className="text-sm font-semibold text-muted">{t("myGroup")}</p><h2 className="flex flex-wrap items-center gap-2 text-xl font-semibold"><span className="truncate">{group.name}</span><LevelBadge level={group.level} /></h2></div>
      </div>
      <div className="mt-4 space-y-3">
        {group.teacher && (
          <div className="flex items-start gap-3">
            <UserAvatar name={group.teacher.fullName} url={group.teacher.avatarUrl} size={40} />
            <div><p className="text-sm text-muted">{t("teacher")}</p><p className="font-display font-semibold">{group.teacher.fullName}</p>{showBio && group.teacher.bio && <p className="mt-0.5 max-w-md text-sm text-muted">{group.teacher.bio}</p>}</div>
          </div>
        )}
        <p className="flex items-start gap-2 text-sm font-semibold"><CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{scheduleSummary(locale, group.schedule)}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
          {group.room && <span className="flex items-center gap-1.5"><DoorOpen className="h-4 w-4" />{group.room}</span>}
          {group.classmates !== undefined && <span className="flex items-center gap-1.5"><Users className="h-4 w-4" />{t("classmates", { n: group.classmates })}</span>}
        </div>
      </div>
    </div>
  );
}
