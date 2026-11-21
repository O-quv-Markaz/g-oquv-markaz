"use client";

import { CheckCircle2, Clock3, QrCode, XCircle } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { ClayTile } from "@/components/ui/ClayIcon";
import { Link } from "@/i18n/navigation";
import { phaseOf, type LessonCtx, type Phase } from "@/lib/attendance-core";
import type { CardLesson, StudentCardData } from "@/lib/attendance-types";
import { weekdayOfKey } from "@/lib/schedule";
import { weekdayName } from "@/lib/weekday";
import { cn } from "@/lib/utils";
import { useServerNow } from "./useServerNow";

const ctx = (l: CardLesson): LessonCtx => ({
  key: l.key, groupId: "", groupName: l.groupName, scheduleId: "", dateKey: l.dateKey, weekday: 0, startTime: l.startTime, endTime: l.endTime,
  startsAt: new Date(l.startsAt), endsAt: new Date(l.endsAt), cancelled: l.cancelled, checkOutPolicy: "REQUIRED",
  windows: { checkInOpensAt: new Date(l.windows.checkInOpensAt), checkInClosesAt: new Date(l.windows.checkInClosesAt), checkOutOpensAt: new Date(l.windows.checkOutOpensAt), checkOutClosesAt: new Date(l.windows.checkOutClosesAt) },
});

function remaining(ms: number, t: (k: "hours" | "minutes") => string) {
  const m = Math.max(0, Math.ceil(ms / 60_000));
  if (m >= 60) return `${Math.floor(m / 60)} ${t("hours")} ${m % 60} ${t("minutes")}`;
  return `${m} ${t("minutes")}`;
}

/** The student's attendance status for the lesson that matters right now (live, from the server clock). */
export function AttendanceCard({ data }: { data: StudentCardData }) {
  const t = useTranslations("att.card");
  const tm = useTranslations("my");
  const locale = useLocale();
  const now = useServerNow(data.now);
  const lessons = data.lessons.map((l) => ({ raw: l, c: ctx(l) }));
  const withPhase = lessons.map((x) => ({ ...x, phase: phaseOf(x.c, now) as Phase }));
  const live = withPhase.find((x) => ["checkin_open", "checkout_open", "in_progress"].includes(x.phase));
  const upcoming = withPhase.filter((x) => x.phase === "upcoming").sort((a, b) => a.c.startsAt.getTime() - b.c.startsAt.getTime())[0];
  const focus = live ?? upcoming;
  const rec = focus ? data.records[focus.raw.key] : undefined;
  const scanNow = focus && (focus.phase === "checkin_open" || focus.phase === "checkout_open");

  // today's finished results
  const todayKey = new Date(now.getTime() + 5 * 3600_000).toISOString().slice(0, 10);
  const todayDone = withPhase.filter((x) => x.raw.dateKey === todayKey && x.phase === "finished" && !x.raw.cancelled);

  let line = t("notLesson");
  if (focus) {
    const c = focus.c;
    if (focus.phase === "upcoming") {
      const ms = c.windows.checkInOpensAt.getTime() - now.getTime();
      line = ms < 36 * 3600_000 ? t("opensIn", { time: remaining(ms, tm) }) : t("nextAt", { group: focus.raw.groupName, day: weekdayName(locale, weekdayOfKey(focus.raw.dateKey)), time: focus.raw.startTime });
    } else if (focus.phase === "checkin_open") line = rec?.checkInAt ? t("inLesson") : t("open");
    else if (focus.phase === "in_progress") line = t("inLesson");
    else line = rec?.checkOutAt ? t("done") : t("outOpen");
  }
  const result = (r: { status: string; lateMinutes: number; noCheckOut: boolean }) =>
    r.status === "PRESENT" ? (r.lateMinutes > 0 ? t("resultLate", { n: r.lateMinutes }) : t("resultPresent")) : r.status === "EXCUSED" ? t("resultExcused") : t("resultAbsent");

  return (
    <div className="card relative h-full p-6" data-testid="attendance-card">
      <div className="flex items-center gap-3">
        <ClayTile tone={scanNow ? 3 : 4} size={52}><QrCode className="h-6 w-6" strokeWidth={2.3} /></ClayTile>
        <div className="min-w-0">
          <h2 className="text-xl font-semibold">{t("title")}</h2>
          {focus && <p className="truncate text-sm text-muted">{focus.raw.groupName} · {focus.raw.startTime}–{focus.raw.endTime}</p>}
        </div>
      </div>
      <p className={cn("mt-4 font-display text-lg font-semibold", scanNow && "text-[#058a68] dark:text-mint")} data-testid="attendance-line">
        {scanNow && <span className="mr-2 inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-mint align-middle" />}{line}
      </p>
      {rec && focus && (
        <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-muted" data-testid="attendance-result">
          {rec.status === "PRESENT" ? <CheckCircle2 className="h-4 w-4 text-mint" /> : <XCircle className="h-4 w-4 text-pink" />}{result(rec)}{rec.noCheckOut && ` · ${t("noCheckOut")}`}
        </p>
      )}
      {todayDone.length > 0 && (
        <ul className="mt-3 space-y-1" data-testid="today-results">
          {todayDone.map((x) => {
            const r = data.records[x.raw.key];
            return <li key={x.raw.key} className="flex items-center gap-1.5 text-sm text-muted"><Clock3 className="h-3.5 w-3.5" />{x.raw.groupName} · {x.raw.startTime}: <b className="text-ink">{r ? result(r) : t("resultNone")}</b></li>;
          })}
        </ul>
      )}
      <div className="mt-4">
        <Link href="/scan"><Button type="button" variant={scanNow ? "primary" : "ghost"} data-testid="scan-button"><QrCode className="h-5 w-5" />{t("scan")}</Button></Link>
      </div>
    </div>
  );
}
