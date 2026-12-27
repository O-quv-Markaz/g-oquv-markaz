import { useTranslations } from "next-intl";
import { Skeleton } from "@/components/ui/Skeleton";

/** Shared "the page is loading" skeleton pieces. They mimic the real layout (heading, stat tiles, filter bar, rows/cards). */
function Frame({ children }: { children: React.ReactNode }) {
  const t = useTranslations("common");
  return (
    <div role="status" aria-busy="true" aria-live="polite" className="space-y-5">
      <span className="sr-only">{t("loading")}…</span>
      {children}
    </div>
  );
}

function Heading({ action = true }: { action?: boolean }) {
  return (
    <div className="flex items-end justify-between gap-3">
      <div className="space-y-2"><Skeleton className="h-9 w-56 max-w-full" /><Skeleton className="h-4 w-72 max-w-full" /></div>
      {action && <Skeleton className="hidden h-12 w-40 sm:block" />}
    </div>
  );
}

function Stats({ n = 4 }: { n?: number }) {
  return <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: n }, (_, i) => <Skeleton key={i} className="h-28 rounded-card" />)}</div>;
}

function Rows({ n = 7 }: { n?: number }) {
  return <div className="space-y-2">{Array.from({ length: n }, (_, i) => <Skeleton key={i} className="h-16" />)}</div>;
}

/** Dashboard: heading, stat tiles, a wide panel and two side panels. */
export function DashboardSkeleton() {
  return (
    <Frame>
      <Heading action={false} />
      <Stats />
      <div className="grid gap-5 lg:grid-cols-3"><Skeleton className="h-72 rounded-card lg:col-span-2" /><Skeleton className="h-72 rounded-card" /></div>
      <Skeleton className="h-56 rounded-card" />
    </Frame>
  );
}

/** Payments / debtors: heading, a few totals, filter bar and table rows. */
export function PaymentsSkeleton() {
  return (
    <Frame>
      <Heading />
      <Stats n={3} />
      <div className="flex flex-wrap gap-3"><Skeleton className="h-12 min-w-56 flex-1" /><Skeleton className="h-12 w-40" /></div>
      <Rows />
    </Frame>
  );
}

/** Homework: heading, tabs/filters and assignment cards. */
export function HomeworkSkeleton() {
  return (
    <Frame>
      <Heading />
      <div className="flex gap-2"><Skeleton className="h-10 w-28 rounded-full" /><Skeleton className="h-10 w-28 rounded-full" /><Skeleton className="h-10 w-28 rounded-full" /></div>
      <div className="grid gap-4 sm:grid-cols-2">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-36 rounded-card" />)}</div>
    </Frame>
  );
}
