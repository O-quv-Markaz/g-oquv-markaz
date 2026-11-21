import { Link } from "@/i18n/navigation";
import { ScrollFade } from "@/components/ui/ScrollFade";
import { cn } from "@/lib/utils";

/** URL-driven tabs (?tab=x), rendered on the server so tab content is only loaded when opened. */
export function Tabs({ base, current, items }: { base: string; current: string; items: { key: string; label: string; soon?: React.ReactNode }[] }) {
  return (
    <ScrollFade className="mb-5 rounded-3xl bg-surface shadow-soft">
      <div className="flex w-max min-w-full gap-1 p-1.5" role="tablist">
      {items.map((i) => (
        <Link
          key={i.key} role="tab" aria-selected={current === i.key} href={`${base}?tab=${i.key}`} replace scroll={false}
          className={cn("flex shrink-0 items-center gap-2 rounded-2xl px-4 py-2.5 font-display font-semibold transition-colors", current === i.key ? "bg-primary text-white shadow-clay" : "text-muted hover:bg-surface-2 hover:text-ink")}
        >
          {i.label}{i.soon}
        </Link>
      ))}
      </div>
    </ScrollFade>
  );
}
