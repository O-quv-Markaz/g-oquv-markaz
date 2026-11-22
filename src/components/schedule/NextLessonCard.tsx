"use client";

import { AnimatePresence, motion } from "framer-motion";
import { CalendarClock, DoorOpen, Hourglass } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useServerNow } from "@/components/attendance/useServerNow";
import { ClayTile } from "@/components/ui/ClayIcon";
import { holidayOn, type HolidayLike } from "@/lib/holiday-core";
import { getCurrentLesson, getNextLesson, splitDuration, type GroupLike, type Lesson } from "@/lib/schedule";
import { weekdayName } from "@/lib/weekday";

export interface LessonGroup { id: string; name: string; room: string | null; status: string; startDate: string; endDate: string | null; schedule: { weekday: number; startTime: string; endTime: string }[] }

const toLike = (g: LessonGroup): GroupLike => ({ ...g, startDate: new Date(g.startDate), endDate: g.endDate ? new Date(g.endDate) : null });

/** Live countdown to the next lesson, computed in the Asia/Tashkent timezone. */
export function NextLessonCard({ groups, nowIso, holidays = [] }: { groups: LessonGroup[]; nowIso: string; holidays?: HolidayLike[] }) {
  const t = useTranslations("my");
  const locale = useLocale();
  const now = useServerNow(nowIso);

  const likes = groups.map((g) => ({ g, like: toLike(g) }));
  const onHoliday = (key: string) => holidayOn(holidays, key) !== null; // a holiday lesson is a cancelled lesson
  const current = likes.map(({ g, like }) => ({ g, l: getCurrentLesson(like, now, onHoliday) })).find((x) => x.l) as { g: LessonGroup; l: Lesson } | undefined;
  // the first lesson that WOULD have been next: if it falls on a holiday we say so, and count down to the next real one
  const skipped = likes.map(({ g, like }) => ({ g, l: getNextLesson(like, now) })).filter((x): x is { g: LessonGroup; l: Lesson } => !!x.l).sort((a, b) => a.l.startsAt.getTime() - b.l.startsAt.getTime())[0];
  const skippedHoliday = skipped && holidayOn(holidays, skipped.l.dateKey);
  const next = likes
    .map(({ g, like }) => ({ g, l: getNextLesson(like, now, 21, onHoliday) }))
    .filter((x): x is { g: LessonGroup; l: Lesson } => !!x.l)
    .sort((a, b) => a.l.startsAt.getTime() - b.l.startsAt.getTime())[0];

  const target = current ? current.l : next?.l;
  const group = current ? current.g : next?.g;
  const ms = target ? (current ? target.endsAt.getTime() : target.startsAt.getTime()) - now.getTime() : 0;
  const d = splitDuration(ms);
  const units: [number, string][] = d.days > 0 ? [[d.days, t("days")], [d.hours, t("hours")], [d.minutes, t("minutes")], [d.seconds, t("seconds")]] : [[d.hours, t("hours")], [d.minutes, t("minutes")], [d.seconds, t("seconds")]];

  return (
    <div className="card relative h-full overflow-hidden p-6" data-testid="next-lesson">
      <div className="flex items-center gap-3">
        <ClayTile tone={current ? 3 : 4} size={52}><Hourglass className="h-6 w-6" strokeWidth={2.3} /></ClayTile>
        <div className="min-w-0">
          <h2 className="text-xl font-semibold">{current ? t("inProgress") : t("nextLesson")}</h2>
          {group && <p className="truncate text-sm text-muted">{group.name}</p>}
        </div>
      </div>
      {skippedHoliday && !current && <p className="mt-3 rounded-2xl bg-sun/25 px-3 py-2 text-sm font-semibold text-[#8a6100]" data-testid="next-holiday">{t("holiday", { name: skippedHoliday.name })} · {skippedHoliday.startDate === skippedHoliday.endDate ? skippedHoliday.startDate : `${skippedHoliday.startDate} – ${skippedHoliday.endDate}`}</p>}

      {!target || !group ? (
        <div className="mt-5"><p className="font-display text-lg font-semibold">{t("nextLessonNone")}</p><p className="mt-1 text-sm text-muted">{t("nextLessonNoneText")}</p></div>
      ) : (
        <>
          <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold text-muted">
            <span className="flex items-center gap-1.5"><CalendarClock className="h-4 w-4" />{weekdayName(locale, target.weekday, "long")} · {target.startTime}–{target.endTime}</span>
            {group.room && <span className="flex items-center gap-1.5"><DoorOpen className="h-4 w-4" />{group.room}</span>}
          </p>
          <p className="mt-4 text-sm font-semibold text-muted">{current ? t("endsIn") : t("startsIn")}</p>
          <div className="mt-2 flex gap-2" role="timer" aria-live="off" data-testid="countdown">
            {units.map(([n, label], i) => (
              <div key={i} className="min-w-16 flex-1 rounded-2xl bg-gradient-to-b from-primary/15 to-primary/5 px-2 py-2.5 text-center ring-1 ring-primary/20">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.span key={n} initial={{ y: -10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 10, opacity: 0 }} transition={{ duration: 0.18 }} className="block font-display text-3xl font-bold tabular-nums leading-none text-primary">{String(n).padStart(2, "0")}</motion.span>
                </AnimatePresence>
                <span className="mt-1 block text-xs font-semibold text-muted">{label}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
