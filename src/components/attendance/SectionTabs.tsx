import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

/** Page-level tabs (separate routes): Today / QR code / Settings. */
export function SectionTabs({ current, items }: { current: string; items: { key: string; label: string; href: string }[] }) {
  return (
    <div className="mb-5 flex gap-1 overflow-x-auto rounded-3xl bg-surface p-1.5 shadow-soft" role="tablist">
      {items.map((i) => (
        <Link key={i.key} role="tab" aria-selected={current === i.key} href={i.href} data-testid={`tab-${i.key}`}
          className={cn("shrink-0 rounded-2xl px-4 py-2.5 font-display font-semibold transition-colors", current === i.key ? "bg-primary text-white shadow-clay" : "text-muted hover:bg-surface-2 hover:text-ink")}>{i.label}</Link>
      ))}
    </div>
  );
}
