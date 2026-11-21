"use client";

import { useEffect, useRef, useState } from "react";
import { useScrollRoot } from "@/components/ui/scroll-root";
import { cn } from "@/lib/utils";

const FIRST_MS = 1600;
const EVERY_MS = 4000;

/**
 * Hero headline that replays a word-by-word 3D rise (with a little blur) and a gradient shimmer every 4 s.
 * - the server renders the plain text, words are split only after mount, so LCP and layout are untouched;
 * - words are split on whitespace only, so oʻ / gʻ, apostrophes and Cyrillic are never cut apart;
 * - the full text is the heading's aria-label, the animated words are aria-hidden;
 * - paused while the tab is hidden or the headline is off screen; disabled with reduced motion.
 */
export function AnimatedHeadline({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const root = useScrollRoot();
  const [split, setSplit] = useState(false);
  const words = text.split(/\s+/).filter(Boolean);

  useEffect(() => {
    const h = ref.current;
    if (!h || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setSplit(true);
  }, []);

  useEffect(() => {
    const h = ref.current;
    if (!split || !h) return;
    let visibleTab = !document.hidden, onScreen = true, timer = 0;
    const play = () => {
      if (!visibleTab || !onScreen) return;
      const spans = Array.from(h.querySelectorAll<HTMLElement>("[data-w]"));
      spans.forEach((s, i) => {
        s.animate(
          [
            { transform: "perspective(700px) rotateX(-75deg) translateY(0.4em)", opacity: 0, filter: "blur(7px)" },
            { transform: "perspective(700px) rotateX(12deg) translateY(-0.06em)", opacity: 1, filter: "blur(0.5px)", offset: 0.65 },
            { transform: "perspective(700px) rotateX(0) translateY(0)", opacity: 1, filter: "blur(0)" },
          ],
          { duration: 820, delay: i * 110, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "backwards" },
        );
        // shimmer: a bright band sweeps across the words in order, then the plain colour comes back
        s.classList.add("hl-shimmer");
        const a = s.animate([{ backgroundPosition: "130% 0" }, { backgroundPosition: "-30% 0" }], { duration: 1100, delay: 250 + i * 150, easing: "ease-in-out", fill: "both" });
        a.finished.then(() => { s.classList.remove("hl-shimmer"); a.cancel(); }).catch(() => undefined);
      });
    };
    const start = () => { window.clearInterval(timer); timer = window.setInterval(play, EVERY_MS); };
    const first = window.setTimeout(() => { play(); start(); }, FIRST_MS);
    const onVis = () => { visibleTab = !document.hidden; };
    document.addEventListener("visibilitychange", onVis);
    const io = new IntersectionObserver(([e]) => { onScreen = !!e?.isIntersecting; }, { root: root?.current ?? null });
    io.observe(h);
    return () => { window.clearTimeout(first); window.clearInterval(timer); document.removeEventListener("visibilitychange", onVis); io.disconnect(); };
  }, [split, root]);

  if (!split) return <h1 ref={ref} className={className}>{text}</h1>;
  return (
    <h1 ref={ref} className={className} aria-label={text}>
      {words.map((w, i) => (
        <span key={i} aria-hidden>
          <span data-w className={cn("inline-block origin-bottom will-change-transform")}>{w}</span>
          {i < words.length - 1 ? " " : null}
        </span>
      ))}
    </h1>
  );
}
