"use client";

import { CalendarClock, ChevronRight, Paperclip } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { EmptyState } from "@/components/admin/common";
import { HwBadge } from "@/components/homework/shared";
import { Link } from "@/i18n/navigation";
import { dueState, formatDateTime } from "@/lib/homework-core";
import { cn } from "@/lib/utils";

export interface StudentItem { id: string; title: string; groupName: string; dueAt: string | null; maxScore: number; status: string; score: number | null; isLate: boolean; files: number }
type Tab = "all" | "todo" | "waiting" | "graded";
const TABS: Tab[] = ["all", "todo", "waiting", "graded"];
const inTab = (tab: Tab, status: string) =>
  tab === "all" || (tab === "todo" && ["TODO", "OVERDUE", "RETURNED"].includes(status)) || (tab === "waiting" && ["SUBMITTED", "LATE"].includes(status)) || (tab === "graded" && status === "GRADED");

/** The student's list: nearest deadline first (the server already sorted), four tabs, one tappable card per task. */
export function StudentHomeworkList({ items, now, hrefBase = "/homework" }: { items: StudentItem[]; now: string; hrefBase?: string }) {
  const t = useTranslations("hw");
  const locale = useLocale();
  const [tab, setTab] = useState<Tab>("all");
  const shown = items.filter((i) => inTab(tab, i.status));
  const count = (k: Tab) => items.filter((i) => inTab(k, i.status)).length;
  return (
    <div>
      <div role="tablist" className="mb-4 flex gap-2 overflow-x-auto pb-1">
        {TABS.map((k) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} data-testid={`hw-tab-${k}`}
            className={cn("min-h-11 shrink-0 rounded-2xl px-4 py-2 font-display text-sm font-semibold ring-1 transition-colors", tab === k ? "bg-primary text-white ring-primary" : "bg-surface-2 ring-line hover:bg-primary/10")}>
            {t(`student.tabs.${k}`)} <span className={cn("ml-1 text-xs", tab === k ? "text-white/80" : "text-muted")}>{count(k)}</span>
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <EmptyState title={t(items.length ? "student.emptyTab" : "student.empty")} text={items.length ? undefined : t("student.emptyText")} mood="happy" compact />
      ) : (
        <ul className="grid gap-3" data-testid="hw-student-list">
          {shown.map((i) => {
            const due = i.dueAt ? new Date(i.dueAt) : null;
            const open = ["TODO", "OVERDUE", "RETURNED"].includes(i.status);
            const ds = open ? dueState(due, new Date(now)) : "later";
            return (
              <li key={i.id}>
                <Link href={`${hrefBase}/${i.id}` as never} className="card flex items-center gap-3 p-4 transition-shadow hover:shadow-md sm:p-5" data-testid="hw-card">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><HwBadge kind="status" value={i.status} />{i.isLate && i.status === "GRADED" && <span className="text-xs font-semibold text-coral">{t("late")}</span>}</div>
                    <h2 className="mt-1.5 truncate text-lg font-semibold sm:text-xl">{i.title}</h2>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                      <span>{i.groupName}</span>
                      <span className={cn("inline-flex items-center gap-1", ds === "overdue" && "font-bold text-pink", ds === "soon" && "font-bold text-coral")}>
                        <CalendarClock className="h-4 w-4" aria-hidden />{due ? t("due.at", { date: formatDateTime(locale, due) }) : t("due.none")}
                      </span>
                      {i.files > 0 && <span className="inline-flex items-center gap-1"><Paperclip className="h-4 w-4" aria-hidden />{t("student.files", { count: i.files })}</span>}
                    </p>
                  </div>
                  {i.status === "GRADED" && i.score !== null && <div className="shrink-0 rounded-2xl bg-mint/20 px-3 py-2 text-center font-display text-lg font-bold text-[#058a68] dark:text-mint">{t("score", { score: i.score, max: i.maxScore })}</div>}
                  <ChevronRight className="h-5 w-5 shrink-0 text-muted" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
