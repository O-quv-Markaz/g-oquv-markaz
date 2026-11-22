import { getNow } from "@/lib/now";
import { loadHolidays } from "@/lib/holiday-db";
import { addDaysToKey, localDateKey as _ldk } from "@/lib/schedule";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { EmptyState, PageHeader } from "@/components/admin/common";
import { MyGroupCard } from "@/components/schedule/MyGroupCard";
import { NextLessonCard } from "@/components/schedule/NextLessonCard";
import { WeeklyTimetable } from "@/components/schedule/WeeklyTimetable";
import { can } from "@/lib/permissions";
import { myGroupsView } from "@/lib/queries";
import { requireUser } from "@/lib/session";
import { redirect } from "@/i18n/navigation";

export default async function MySchedule({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  if (!can(user, "schedule:read")) redirect({ href: "/403", locale });
  const t = await getTranslations("my");
  const groups = await myGroupsView(user.id);
  const nowIso = getNow().toISOString();
  const holidays = await loadHolidays(addDaysToKey(_ldk(getNow()), -7), addDaysToKey(_ldk(getNow()), 60));

  return (
    <>
      <PageHeader title={t("scheduleTitle")} />
      {groups.length === 0 ? (
        <EmptyState title={t("noGroupTitle")} text={t("noGroupText")} mood="happy" />
      ) : (
        <div className="space-y-5">
          <div className="grid gap-5 lg:grid-cols-2">
            <NextLessonCard holidays={holidays} nowIso={nowIso} groups={groups.map((g) => ({ id: g.id, name: g.name, room: g.room, status: g.status, startDate: g.startDate, endDate: g.endDate, schedule: g.schedule }))} />
            <div className="space-y-5">{groups.map((g) => <MyGroupCard key={g.id} group={g} showBio />)}</div>
          </div>
          <h2 className="text-xl font-semibold">{t("weekly")}</h2>
          <WeeklyTimetable holidays={holidays} linkGroups={false} showTeacher nowIso={nowIso} groups={groups.map((g) => ({ id: g.id, name: g.name, level: g.level, room: g.room, status: g.status, teacherName: g.teacher?.fullName, schedule: g.schedule }))} />
        </div>
      )}
    </>
  );
}
