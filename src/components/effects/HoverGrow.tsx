"use client";

import { useEffect } from "react";

/**
 * Site-wide hover grow, installed once in the root layout (one delegated listener, nothing per element).
 * It animates the independent CSS `scale` property with the Web Animations API, so it never fights Tailwind
 * transforms, Framer Motion inline transforms or existing `transition` rules, and it never changes layout.
 *
 *  - small things (buttons, links, tabs, chips/badges/icons marked `data-grow`) → ×1.05
 *  - short headings and cards → ×1.02 (only when no small element is under the pointer)
 *  - the growth is capped to ~10px per side so wide elements never poke out of their containers
 *  - never on inputs, table rows, long paragraphs, disabled things, or anything inside `[data-no-grow]`
 * Opt a subtree out with `data-no-grow`; opt an extra element in with `data-grow` (small) or `data-grow="card"`.
 */
const SMALL = 'a[href], button, [role="button"], [role="tab"], [role="menuitem"], [role="radio"], [role="checkbox"], summary, [data-grow]:not([data-grow="card"])';
const LARGE = '.card, [data-grow="card"], h1, h2, h3, h4';
const BLOCKED = 'input, textarea, select, option, table, thead, tbody, tr, td, th, [data-no-grow], [aria-disabled="true"], [disabled], canvas, iframe';
const EASE = "cubic-bezier(0.34, 1.45, 0.64, 1)"; // a short spring-like overshoot
const MAX_GROW_PX = 10;
const HEADING_MAX_CHARS = 90;

const running = new Map<Element, Animation>();

function to(el: HTMLElement, target: number) {
  const prev = running.get(el);
  const cs = getComputedStyle(el).scale;
  const from = !cs || cs === "none" ? "1" : cs.split(" ")[0]!;
  prev?.cancel();
  const a = el.animate({ scale: [from, String(target)] }, { duration: target === 1 ? 180 : 260, easing: target === 1 ? "ease-out" : EASE, fill: "forwards" });
  running.set(el, a);
  if (target === 1) a.onfinish = () => { a.cancel(); if (running.get(el) === a) running.delete(el); };
}

function scaleFor(el: HTMLElement, tier: number) {
  const r = el.getBoundingClientRect(); // one read per hover, not per frame
  const longest = Math.max(r.width, r.height);
  if (longest < 1) return 1;
  return Math.max(1, Math.min(tier, 1 + (2 * MAX_GROW_PX) / longest));
}

function targetsOf(start: Element | null): Map<HTMLElement, number> {
  const out = new Map<HTMLElement, number>();
  if (!start || start.closest(BLOCKED)) return out;
  const small = start.closest<HTMLElement>(SMALL);
  if (small && !small.closest(BLOCKED)) {
    out.set(small, scaleFor(small, 1.05));
    return out; // only the innermost small element: a growing parent would slide it out from under the pointer
  }
  const large = start.closest<HTMLElement>(LARGE);
  if (large && !large.closest(BLOCKED) && large !== small) {
    const heading = /^H[1-4]$/.test(large.tagName);
    if (!heading || (large.textContent ?? "").length <= HEADING_MAX_CHARS) out.set(large, scaleFor(large, 1.02));
  }
  return out;
}

export function HoverGrow() {
  useEffect(() => {
    const mq = window.matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
    if (!mq.matches) return;
    let active = new Map<HTMLElement, number>();
    const onOver = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const next = targetsOf(e.target instanceof Element ? e.target : null);
      for (const el of active.keys()) if (!next.has(el)) to(el, 1);
      for (const [el, s] of next) if (!active.has(el)) to(el, s);
      active = next;
    };
    const onLeave = () => { for (const el of active.keys()) to(el, 1); active = new Map(); };
    document.addEventListener("pointerover", onOver, { passive: true });
    document.documentElement.addEventListener("mouseleave", onLeave);
    window.addEventListener("blur", onLeave);
    return () => {
      document.removeEventListener("pointerover", onOver);
      document.documentElement.removeEventListener("mouseleave", onLeave);
      window.removeEventListener("blur", onLeave);
      for (const a of running.values()) a.cancel();
      running.clear();
    };
  }, []);
  return null;
}
