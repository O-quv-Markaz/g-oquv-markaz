"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Horizontally scrollable area with no visible scrollbar: soft fades at the edges that still have content to reveal,
 * so users can tell it scrolls. `tone` is the colour of the surface behind the area.
 */
export function ScrollFade({
  children, className, innerClassName, tone = "surface", axis = "x",
}: { children: ReactNode; className?: string; innerClassName?: string; tone?: "surface" | "bg"; axis?: "x" | "both" }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });
  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setEdge((p) => (p.left === left && p.right === right ? p : { left, right }));
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [update]);
  const from = tone === "bg" ? "from-bg" : "from-surface";
  return (
    <div className={cn("relative", className)}>
      <div ref={ref} onScroll={update} className={cn(axis === "both" ? "overflow-auto" : "overflow-x-auto", innerClassName)}>{children}</div>
      <span aria-hidden className={cn("pointer-events-none absolute inset-y-0 left-0 z-20 w-8 rounded-l-[inherit] bg-gradient-to-r to-transparent shadow-[inset_8px_0_8px_-8px_rgb(7_58_75/0.25)] transition-opacity duration-200", from, edge.left ? "opacity-100" : "opacity-0")} />
      <span aria-hidden className={cn("pointer-events-none absolute inset-y-0 right-0 z-20 w-8 rounded-r-[inherit] bg-gradient-to-l to-transparent shadow-[inset_-8px_0_8px_-8px_rgb(7_58_75/0.25)] transition-opacity duration-200", from, edge.right ? "opacity-100" : "opacity-0")} />
    </div>
  );
}
