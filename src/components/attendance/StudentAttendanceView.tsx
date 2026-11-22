"use client";

import { RateNote } from "@/components/attendance/RateNote";
import { ChevronLeft, ChevronRight, Flame, MapPin } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { EmptyState, StatusBadge } from "@/components/admin/common";
import { AnimatedNumber, Item, ProgressRing, Stagger, TiltCard } from "@/components/ui/motion";
import { Link } from "@/i18n/navigation";
import type { DayItem, StudentAttendanceData } from "@/lib/attendance-types";
import { addDaysToKey, weekdayOfKey } from "@/lib/schedule";
import { formatDay, timeOfDay, weekdayName } from "@/lib/weekday";
import { cn } from "@/lib/utils";

const MONTHS: Record<string, string[]> = {
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  uz: ["Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun", "Iyul", "Avgust", "Sentabr", "Oktabr", "Noyabr", "Dekabr"],
  ru: ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"],
};
export const monthTitle = (locale: string, month: string) => `${(MONTHS[locale] ?? MONTHS.en!)[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;
export const shiftMonth = (month: string, n: number) => { const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };

const tone: Record<string, string> = {
  PRESENT: "bg-mint/70 text-deep", LATE: "bg-sun text-deep", ABSENT: "bg-pink text-white", EXCUSED: "bg-primary/30 text-primary",
  UPCOMING: "bg-surface-2 text-muted ring-1 ring-line", CANCELLED: "bg-line text-muted line-through", NONE: "bg-transparent text-muted",
};
function dayTone(items: DayItem[]): string {
  if (items.some((i) => i.status === "ABSENT")) return "ABSENT";
  if (items.some((i) => i.status === "PRESENT" && i.late > 0)) return "LATE";
  if (items.some((i) => i.status === "PRESENT")) return "PRESENT";
  if (items.some((i) => i.status === "EXCUSED")) return "EXCUSED";
  if (items.some((i) => i.status === "UPCOMING")) return "UPCOMING";
  if (items.some((i) => i.status === "CANCELLED")) return "CANCELLED";
  return "NONE";
}

export function StudentAttendanceView({ data, baseHref }: { data: StudentAttendanceData; baseHref: string }) {
  const t = useTranslations("att.my");
  const ts = useTranslations("att.st");
  const locale = useLocale();
  const sep = baseHref.includes("?") ? "&" : "?";
  const first = `${data.month}-01`;
  const days = new Date(Date.UTC(Number(data.month.slice(0, 4)), Number(data.month.slice(5)), 0)).getUTCDate();
  const offset = (weekdayOfKey(first) + 6) % 7; // Monday first
  const cells: (string | null)[] = [...Array(offset).fill(null), ...Array.from({ length: days }, (_, i) => addDaysToKey(first, i))];
  const hasAny = data.totals.present + data.totals.absent + data.totals.excused > 0;
  const label = (it: DayItem) => it.status === "PRESENT" ? (it.late > 0 ? ts("late", { n: it.late }) : ts("PRESENT")) : it.status === "ABSENT" ? ts("ABSENT") : it.status === "EXCUSED" ? ts("EXCUSED") : it.status === "CANCELLED" ? t("cancelled") : t("upcoming");

  return (
    <div className="space-y-5" data-testid="student-attendance">
      <RateNote />
      <Stagger gap={0.06} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Item><TiltCard className="card flex h-full flex-wrap items-center gap-x-4 gap-y-2 p-5">
          <ProgressRing value={data.percent ?? 0} size={84} stroke={10} color="rgb(var(--mint))"><span className="font-display text-xl font-bold" data-testid="percent">{data.percent === null ? "—" : <><AnimatedNumber value={data.percent} />%</>}</span></ProgressRing>
          <div className="min-w-0"><p className="font-display text-lg font-semibold">{t("percent")}</p>{data.percent === null && <p className="text-sm text-muted">{t("noData")}</p>}</div>
        </TiltCard></Item>
        <Item><TiltCard className="card h-full p-5">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-coral/20 text-coral"><Flame className="h-6 w-6" /></span>
          <p className="mt-2 font-display text-4xl font-bold" data-testid="streak"><AnimatedNumber value={data.streak} /></p>
          <p className="font-semibold">{t("streak")}</p><p className="text-sm text-muted">{t("streakHint")}</p>
        </TiltCard></Item>
        <Item className="sm:col-span-2 lg:col-span-1"><div className="card grid h-full grid-cols-2 gap-3 p-5 text-center sm:grid-cols-4 lg:grid-cols-2">
          {([["present", data.totals.present, "bg-mint/70"], ["late", data.totals.late, "bg-sun"], ["absent", data.totals.absent, "bg-pink text-white"], ["excused", data.totals.excused, "bg-primary/30"]] as const).map(([k, n, c]) => (
            <div key={k}><span className={cn("mx-auto grid h-12 w-12 place-items-center rounded-2xl font-display text-xl font-bold text-deep", c)} data-testid={`total-${k}`}>{n}</span><p className="mt-2 break-words text-xs font-semibold text-muted">{t(k)}</p></div>
          ))}
        </div></Item>
      </Stagger>

      <div className="card p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="text-xl font-semibold">{t("calendar")} · {monthTitle(locale, data.month)}</h2>
          <div className="flex gap-1.5">
            <Link href={`${baseHref}${sep}month=${shiftMonth(data.month, -1)}`} scroll={false} aria-label="‹" className="grid h-10 w-10 place-items-center rounded-xl bg-surface-2 ring-1 ring-line hover:bg-primary/10"><ChevronLeft className="h-5 w-5" /></Link>
            <Link href={`${baseHref}${sep}month=${shiftMonth(data.month, 1)}`} scroll={false} aria-label="›" className="grid h-10 w-10 place-items-center rounded-xl bg-surface-2 ring-1 ring-line hover:bg-primary/10"><ChevronRight className="h-5 w-5" /></Link>
          </div>
        </div>
        <div className="mx-auto grid max-w-xl grid-cols-7 gap-1.5 text-center text-xs font-semibold text-muted sm:gap-2">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => <div key={d}>{weekdayName(locale, d)}</div>)}
          {cells.map((k, i) => {
            if (!k) return <div key={`b${i}`} />;
            const items = data.days[k] ?? [];
            const tn = dayTone(items);
            return (
              <div key={k} data-testid={`day-${k}`} data-tone={tn} title={items.map((it) => `${it.groupName} ${it.startTime}: ${label(it)}`).join("\n")}
                className={cn("grid aspect-square place-items-center rounded-xl font-display text-sm font-bold sm:rounded-2xl sm:text-base", tone[tn], k === data.today && "ring-2 ring-primary ring-offset-2 ring-offset-surface")}>
                <span className="relative">{Number(k.slice(8))}{items.some((x) => x.flagged) && <MapPin className="absolute -right-3 -top-2 h-3 w-3" />}</span>
              </div>
            );
          })}
        </div>
        <div className="mx-auto mt-4 flex max-w-xl flex-wrap gap-x-4 gap-y-1.5 text-xs font-semibold text-muted">
          {([["PRESENT", ts("PRESENT")], ["LATE", t("late")], ["ABSENT", ts("ABSENT")], ["EXCUSED", ts("EXCUSED")], ["UPCOMING", t("upcoming")], ["CANCELLED", t("cancelled")]] as const).map(([k, l]) => (
            <span key={k} className="flex items-center gap-1.5"><span className={cn("h-3.5 w-3.5 rounded-md", tone[k])} />{l}</span>
          ))}
        </div>
      </div>

      <div className="card p-5 sm:p-6">
        <h2 className="mb-3 text-xl font-semibold">{t("recent")}</h2>
        {!hasAny && data.recent.length === 0 ? <EmptyState compact title={t("emptyTitle")} text={t("emptyText")} mood="happy" /> : (
          <ul className="divide-y divide-line/70" data-testid="recent">
            {data.recent.map((r, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className="font-display font-semibold">{r.groupName}</p>
                  <p className="text-sm text-muted">{formatDay(locale, `${r.dateKey}T05:00:00Z`)} · {r.startTime}–{r.endTime}</p>
                  <p className="text-sm text-muted">{r.checkInAt && t("in", { time: timeOfDay(r.checkInAt) })}{r.checkOutAt && ` · ${t("out", { time: timeOfDay(r.checkOutAt) })}`}{r.noCheckOut && ` · ${t("noOut")}`}</p>
                  {r.flagged && <p className="flex items-center gap-1 text-sm font-semibold text-coral"><MapPin className="h-3.5 w-3.5" />{t("flagged")}</p>}
                </div>
                <div className="text-right">
                  <StatusBadge status={r.status === "PRESENT" ? "ACTIVE" : r.status === "EXCUSED" ? "PLANNED" : "INACTIVE"} label={r.status === "PRESENT" ? ts("PRESENT") : label(r)} />
                  {r.status === "PRESENT" && r.late > 0 && <p className="mt-1 text-sm font-semibold text-coral">{ts("late", { n: r.late })}</p>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
