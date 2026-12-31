"use client";

import { useEffect, useRef, useState } from "react";

/** True when the visitor asked for less motion: the scripts then skip their waits and count-ups (the CSS is switched off by itself). */
export const reducedMotion = (): boolean => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** A number that counts up (or down) to its new value; pulses once when it grew. Only the text changes: about 40 tiny renders. */
export function useCountUp(value: number, ms = 700): { shown: number; pulsing: boolean } {
  const [shown, setShown] = useState(value);
  const [pulsing, setPulsing] = useState(false);
  const from = useRef(value), raf = useRef(0), shownRef = useRef(value);
  useEffect(() => {
    if (value === shownRef.current) return;
    const grew = value > shownRef.current;
    if (reducedMotion()) { shownRef.current = value; setShown(value); return; }
    from.current = shownRef.current;
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms), eased = 1 - (1 - k) ** 3;
      const v = Math.round(from.current + (value - from.current) * eased);
      shownRef.current = v; setShown(v);
      if (k < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    let off: ReturnType<typeof setTimeout> | undefined;
    if (grew) { setPulsing(true); off = setTimeout(() => setPulsing(false), 650); }
    return () => { cancelAnimationFrame(raf.current); if (off) clearTimeout(off); };
  }, [value, ms]);
  return { shown, pulsing };
}

const COLORS = ["#ff6b6b", "#feca57", "#48dbfb", "#1dd1a1", "#ff9ff3", "#a29bfe", "#ffffff"];
/** Confetti made of 44 small coloured bits falling with CSS (no files, no library); removes itself after the fall. */
export function Confetti({ n = 44 }: { n?: number }) {
  const [on, setOn] = useState(true);
  useEffect(() => { const t = setTimeout(() => setOn(false), 5200); return () => clearTimeout(t); }, []);
  if (!on) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-[75] overflow-hidden" aria-hidden data-testid="game-confetti">
      {Array.from({ length: n }, (_, i) => {
        const r = (k: number) => { const x = Math.sin((i + 1) * 9301 + k * 49297) * 233280; return x - Math.floor(x); };
        return <i key={i} className="g-confetti" style={{ left: `${r(1) * 100}%`, backgroundColor: COLORS[i % COLORS.length], borderRadius: i % 3 === 0 ? "50%" : "2px", "--cx": `${(r(2) - 0.5) * 240}px`, "--cr": `${360 + r(3) * 720}deg`, "--cd": `${2.6 + r(4) * 1.8}s`, "--cl": `${r(5) * 0.9}s` } as React.CSSProperties} />;
      })}
    </div>
  );
}

/** A "+300" that flies from where it was earned to the team's score tile. */
export interface Fly { id: number; text: string; x: number; y: number; dx: number; dy: number; color: string }
export function Flies({ flies }: { flies: Fly[] }) {
  return (
    <>
      {flies.map((f) => (
        <div key={f.id} className="g-fly pointer-events-none fixed z-[80] font-display text-6xl font-extrabold" data-testid="game-fly"
          style={{ left: f.x, top: f.y, color: f.color, textShadow: "0 3px 12px rgb(0 0 0 / 0.55)", "--dx": `${f.dx}px`, "--dy": `${f.dy}px` } as React.CSSProperties}>{f.text}</div>
      ))}
    </>
  );
}
