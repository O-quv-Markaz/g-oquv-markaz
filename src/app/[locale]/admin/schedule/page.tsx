import { getNow } from "@/lib/now";
import { loadHolidays } from "@/lib/holiday-db";
import { addDaysToKey, localDateKey as _ldk } from "@/lib/schedule";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { ClearFilters, EmptyState, FilterSelect, PageHeader } from "@/components/admin/common";
import { WeeklyTimetable } from "@/components/schedule/WeeklyTimetable";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/Button";
import { db } from "@/lib/db";
import { scheduleGroups, teacherOptions } from "@/lib/queries";
import { requireUser } from "@/lib/session";

export default async function SchedulePage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ teacher?: string; room?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "schedule:read", locale);
  const isAdmin = user.role === "ADMIN";
  const t = await getTranslations("admin.schedulePage");
  const tg = await getTranslations("admin.groupsPage");
  const [groups, teachers, roomRows] = await Promise.all([
    scheduleGroups(user, { teacher: sp.teacher, room: sp.room }),
    isAdmin ? teacherOptions() : [],
    db.group.findMany({ where: { status: { not: "ARCHIVED" }, room: { not: null }, ...(isAdmin ? {} : { teacherId: user.id }) }, select: { room: true }, distinct: ["room"], orderBy: { room: "asc" } }),
  ]);
  const rooms = roomRows.map((r) => r.room!).filter(Boolean);
  const total = await db.group.count({ where: { status: { not: "ARCHIVED" }, ...(isAdmin ? {} : { teacherId: user.id }) } });

  const holidays = await loadHolidays(addDaysToKey(_ldk(getNow()), -7), addDaysToKey(_ldk(getNow()), 60));
  return (
    <>
      <PageHeader title={t("title")} subtitle={isAdmin ? t("subtitleAdmin") : t("subtitleTeacher")} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {isAdmin && <FilterSelect param="teacher" label={t("teacher")} options={[{ value: "", label: t("allTeachers") }, ...teachers.map((x) => ({ value: x.id, label: x.fullName }))]} />}
        <FilterSelect param="room" label={t("room")} options={[{ value: "", label: t("allRooms") }, ...rooms.map((r) => ({ value: r, label: r }))]} />
        <ClearFilters />
      </div>
      {total === 0 ? (
        <EmptyState title={t("emptyTitle")} text={isAdmin ? t("emptyText") : t("emptyTeacher")} action={<Link href="/admin/groups/new"><Button type="button">{tg("add")}</Button></Link>} />
      ) : (
        <WeeklyTimetable
          holidays={holidays} showTeacher={isAdmin} nowIso={getNow().toISOString()}
          groups={groups.map((g) => ({ id: g.id, name: g.name, level: g.level, room: g.room, status: g.status, teacherName: g.teacher?.fullName, schedule: g.schedule }))}
        />
      )}
    </>
  );
}
