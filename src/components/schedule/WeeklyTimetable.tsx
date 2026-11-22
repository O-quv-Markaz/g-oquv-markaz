"use client";

import { ScrollFade } from "@/components/ui/ScrollFade";
import { AnimatePresence, motion, type PanInfo } from "framer-motion";
import { ChevronLeft, ChevronRight, DoorOpen, UserRound } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { levelColor } from "@/components/admin/common";
import { Link } from "@/i18n/navigation";
import { holidayOn, type HolidayLike } from "@/lib/holiday-core";
import { addDaysToKey, localDateKey, localMinutes, localWeekday, minutesToTime, timeToMinutes, WEEK_ORDER } from "@/lib/schedule";
import { weekdayName } from "@/lib/weekday";
import { cn } from "@/lib/utils";

export interface TimetableGroup {
  id: string;
  name: string;
  level: string | null;
  room: string | null;
  status: string;
  teacherName?: string | null;
  schedule: { weekday: number; startTime: string; endTime: string }[];
}
interface Block { g: TimetableGroup; weekday: number; start: number; end: number; lane: number; lanes: number }

const HOUR_PX = 64;

/** Side-by-side lanes for lessons that overlap on one day. */
function layoutDay(blocks: Omit<Block, "lane" | "lanes">[]): Block[] {
  const sorted = [...blocks].sort((a, b) => a.start - b.start || a.end - b.end);
  const out: Block[] = [];
  let cluster: Block[] = [];
  let clusterEnd = -1;
  const flush = () => { const lanes = Math.max(1, ...cluster.map((b) => b.lane + 1)); cluster.forEach((b) => (b.lanes = lanes)); out.push(...cluster); cluster = []; };
  for (const b of sorted) {
    if (cluster.length && b.start >= clusterEnd) flush();
    const used = new Set(cluster.filter((c) => c.end > b.start).map((c) => c.lane));
    let lane = 0; while (used.has(lane)) lane++;
    cluster.push({ ...b, lane, lanes: 1 });
    clusterEnd = Math.max(clusterEnd, b.end);
  }
  flush();
  return out;
}

function useNow(initialIso: string) {
  const [now, setNow] = useState(() => new Date(initialIso));
  useEffect(() => { const id = setInterval(() => setNow(new Date()), 30_000); setNow(new Date()); return () => clearInterval(id); }, []);
  return now;
}

function GroupWrapper({ g, children, className, style, linkGroups, openLabel }: { g: TimetableGroup; children: React.ReactNode; className?: string; style?: React.CSSProperties; linkGroups?: boolean; openLabel: string }) {
  return linkGroups ? <Link href={`/admin/groups/${g.id}`} className={className} style={style} aria-label={`${openLabel}: ${g.name}`}>{children}</Link> : <div className={className} style={style}>{children}</div>;
}

export function WeeklyTimetable({ groups, nowIso, showTeacher, linkGroups = true, holidays = [] }: { groups: TimetableGroup[]; nowIso: string; showTeacher?: boolean; linkGroups?: boolean; holidays?: HolidayLike[] }) {
  const t = useTranslations("admin.schedulePage");
  const locale = useLocale();
  const now = useNow(nowIso);
  const today = localWeekday(now);
  const nowMin = localMinutes(now);
  // holidays of the CURRENT week (Monday first): weekday -> holiday name. Lessons on those days do not take place.
  const holidayByWeekday = useMemo(() => {
    const today0 = localDateKey(now);
    const monday = addDaysToKey(today0, -((localWeekday(now) + 6) % 7));
    const m = new Map<number, string>();
    WEEK_ORDER.forEach((wd, i) => { const h = holidayOn(holidays, addDaysToKey(monday, i)); if (h) m.set(wd, h.name); });
    return m;
  }, [holidays, now]);

  const blocksByDay = useMemo(() => {
    const m = new Map<number, Block[]>();
    for (const d of WEEK_ORDER) {
      const raw = groups.flatMap((g) => g.schedule.filter((s) => s.weekday === d).map((s) => ({ g, weekday: d, start: timeToMinutes(s.startTime), end: timeToMinutes(s.endTime) })));
      m.set(d, layoutDay(raw));
    }
    return m;
  }, [groups]);

  const all = [...blocksByDay.values()].flat();
  const minH = Math.min(8, ...all.map((b) => Math.floor(b.start / 60)));
  const maxH = Math.max(19, ...all.map((b) => Math.ceil(b.end / 60)));
  const hours = Array.from({ length: maxH - minH + 1 }, (_, i) => minH + i);
  const height = (maxH - minH) * HOUR_PX;

  const [day, setDay] = useState<number>(today);
  const [dir, setDir] = useState(1);
  const step = (d: 1 | -1) => { setDir(d); setDay((cur) => WEEK_ORDER[(WEEK_ORDER.indexOf(cur as never) + d + 7) % 7]!); };
  const onDragEnd = (_: unknown, info: PanInfo) => { if (info.offset.x < -60) step(1); else if (info.offset.x > 60) step(-1); };

  const tone = (g: TimetableGroup) => levelColor[g.level ?? ""] ?? levelColor.C1!;

  return (
    <div data-testid="timetable">
      {/* ---------- desktop: week grid ---------- */}
      <ScrollFade className="card hidden md:block">
        <div className="min-w-[760px]">
          <div className="grid grid-cols-[56px_repeat(7,1fr)] border-b border-line/70 bg-surface-2">
            <div />
            {WEEK_ORDER.map((d) => (
              <div key={d} className={cn("py-3 text-center font-display font-semibold", d === today && "text-primary")}>
                {weekdayName(locale, d)}
                {d === today && <span className="ml-1.5 inline-block h-2 w-2 rounded-full bg-primary align-middle" aria-label={t("today")} />}
                {holidayByWeekday.has(d) && <span className="mx-1 mt-0.5 block truncate rounded-md bg-sun/30 px-1 text-[11px] font-bold text-[#8a6100]" data-testid="holiday-label" title={holidayByWeekday.get(d)}>{t("holiday", { name: holidayByWeekday.get(d)! })}</span>}
              </div>
            ))}
          </div>
          <div className="relative grid grid-cols-[56px_repeat(7,1fr)]" style={{ height }}>
            <div className="relative">
              {hours.slice(0, -1).map((h) => (
                <div key={h} className="absolute right-2 -translate-y-2 text-xs font-semibold text-muted" style={{ top: (h - minH) * HOUR_PX }}>{String(h).padStart(2, "0")}:00</div>
              ))}
            </div>
            {WEEK_ORDER.map((d) => (
              <div key={d} className={cn("relative border-l border-line/70", d === today && "bg-primary/[0.05]", holidayByWeekday.has(d) && "bg-sun/10 [&_a]:opacity-40 [&_div.absolute]:opacity-40")}>
                {hours.slice(0, -1).map((h) => <div key={h} className="absolute inset-x-0 border-t border-line/50" style={{ top: (h - minH) * HOUR_PX }} />)}
                {blocksByDay.get(d)!.map((b, i) => {
                  const live = d === today && nowMin >= b.start && nowMin < b.end;
                  const c = tone(b.g);
                  return (
                    <GroupWrapper linkGroups={linkGroups} openLabel={t("openGroup")}
                      key={`${b.g.id}-${i}`} g={b.g}
                      className={cn("absolute overflow-hidden rounded-xl border-l-4 px-2 py-1 text-xs shadow-soft transition-transform hover:z-10 hover:scale-[1.03]", c.bg, c.text, live && "ring-2 ring-primary", b.g.status === "PLANNED" && "border-dashed opacity-80")}
                      style={{ top: (b.start / 60 - minH) * HOUR_PX + 1, height: ((b.end - b.start) / 60) * HOUR_PX - 2, left: `calc(${(b.lane / b.lanes) * 100}% + 2px)`, width: `calc(${100 / b.lanes}% - 4px)`, borderLeftColor: c.bar }}
                    >
                      <span className="block truncate font-display text-[13px] font-bold leading-tight">{b.g.name}</span>
                      <span className="block truncate opacity-80">{minutesToTime(b.start)}–{minutesToTime(b.end)}{b.g.room ? ` · ${b.g.room}` : ""}</span>
                      {showTeacher && b.g.teacherName && <span className="block truncate opacity-80">{b.g.teacherName}</span>}
                    </GroupWrapper>
                  );
                })}
                {d === today && nowMin >= minH * 60 && nowMin <= maxH * 60 && (
                  <div className="pointer-events-none absolute inset-x-0 z-20" style={{ top: (nowMin / 60 - minH) * HOUR_PX }} data-testid="now-line">
                    <div className="relative h-0.5 bg-pink"><span className="absolute -left-1 -top-1 h-2.5 w-2.5 rounded-full bg-pink" /><span className="absolute -top-5 right-1 rounded-md bg-pink px-1.5 py-0.5 text-[10px] font-bold text-white">{t("now")}</span></div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </ScrollFade>

      {/* ---------- mobile: day agenda with swipe ---------- */}
      <div className="md:hidden">
        <div className="mb-3 flex items-center gap-1">
          <button type="button" onClick={() => step(-1)} aria-label={t("prevDay")} className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-surface shadow-soft"><ChevronLeft className="h-5 w-5" /></button>
          <div className="flex flex-1 justify-between gap-1" role="tablist">
            {WEEK_ORDER.map((d) => (
              <button key={d} type="button" role="tab" aria-selected={d === day} onClick={() => { setDir(WEEK_ORDER.indexOf(d as never) > WEEK_ORDER.indexOf(day as never) ? 1 : -1); setDay(d); }}
                className={cn("relative flex-1 rounded-xl py-2 text-center font-display text-xs font-semibold", d === day ? "bg-primary text-white shadow-clay" : "bg-surface text-muted")}>
                {weekdayName(locale, d)}
                {d === today && <span className={cn("absolute right-1 top-1 h-1.5 w-1.5 rounded-full", d === day ? "bg-sun" : "bg-primary")} />}
                {(blocksByDay.get(d)?.length ?? 0) > 0 && <span className={cn("mx-auto mt-1 block h-1 w-1 rounded-full", d === day ? "bg-white" : "bg-muted")} />}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => step(1)} aria-label={t("nextDay")} className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-surface shadow-soft"><ChevronRight className="h-5 w-5" /></button>
        </div>
        <p className="mb-2 font-display text-lg font-semibold">{weekdayName(locale, day, "long")}{day === today && <span className="ml-2 rounded-full bg-primary/15 px-2 py-0.5 text-xs font-bold text-primary">{t("today")}</span>}</p>
        {holidayByWeekday.has(day) && <p className="mb-2 rounded-2xl bg-sun/25 px-4 py-2 font-display font-semibold text-[#8a6100]" data-testid="holiday-banner">{t("holiday", { name: holidayByWeekday.get(day)! })}</p>}
        <AnimatePresence mode="wait" initial={false} custom={dir}>
          <motion.ul
            key={day} custom={dir} drag="x" dragConstraints={{ left: 0, right: 0 }} dragElastic={0.25} onDragEnd={onDragEnd}
            initial={{ opacity: 0, x: dir * 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: dir * -40 }} transition={{ duration: 0.22 }}
            className="min-h-40 touch-pan-y space-y-3" aria-label={t("swipe")}
          >
            {(blocksByDay.get(day) ?? []).length === 0 && <li className="card px-4 py-8 text-center text-muted">{t("noLessons")}</li>}
            {[...(blocksByDay.get(day) ?? [])].sort((a, b) => a.start - b.start).map((b, i) => {
              const live = day === today && nowMin >= b.start && nowMin < b.end;
              const c = tone(b.g);
              return (
                <li key={`${b.g.id}-${i}`}>
                  <GroupWrapper linkGroups={linkGroups} openLabel={t("openGroup")} g={b.g} className={cn("card flex gap-3 border-l-8 p-4", live && "ring-2 ring-primary")} style={{ borderLeftColor: c.bar }}>
                    <div className="w-16 shrink-0 font-display font-bold leading-tight">{minutesToTime(b.start)}<span className="block text-sm font-medium text-muted">{minutesToTime(b.end)}</span></div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-display text-lg font-semibold">{b.g.name}</p>
                      <p className="mt-0.5 flex flex-wrap gap-x-3 text-sm text-muted">
                        {b.g.room && <span className="flex items-center gap-1"><DoorOpen className="h-4 w-4" />{b.g.room}</span>}
                        {showTeacher && b.g.teacherName && <span className="flex items-center gap-1"><UserRound className="h-4 w-4" />{b.g.teacherName}</span>}
                      </p>
                    </div>
                    {live && <span className="self-start rounded-full bg-pink px-2 py-0.5 text-xs font-bold text-white">{t("now")}</span>}
                  </GroupWrapper>
                </li>
              );
            })}
          </motion.ul>
        </AnimatePresence>
      </div>
    </div>
  );
}
