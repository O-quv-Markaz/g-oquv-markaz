import type { ReactNode } from "react";

/** A sentence with its new words highlighted (the marks come from the server: character ranges). */
export function Highlighted({ text, marks, className, "data-testid": testId }: { text: string; marks: { start: number; end: number }[]; className?: string; "data-testid"?: string }) {
  const parts: ReactNode[] = [];
  let at = 0;
  [...marks].sort((a, b) => a.start - b.start).forEach((m, i) => {
    if (m.start < at || m.end > text.length) return;
    if (m.start > at) parts.push(text.slice(at, m.start));
    parts.push(<mark key={i} className="rounded-md bg-sun/60 px-1 font-bold text-deep dark:bg-sun/30 dark:text-sun">{text.slice(m.start, m.end)}</mark>);
    at = m.end;
  });
  if (at < text.length) parts.push(text.slice(at));
  return <p className={className} data-testid={testId}>{parts}</p>;
}
