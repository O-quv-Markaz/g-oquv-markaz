"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Graph-paper background behind all content. A static layer holds the grid and "+" markers (drawn once per resize);
 * a second canvas lights up the cells around the mouse and lets passed cells fade out. The animation loop runs only
 * while a cell is lit. Off on touch devices and with reduced motion.
 */
const CELL = 36;
const RADIUS = 2.6; // cells
const FADE_MS = 1800;
const PALETTE: [number, number, number][] = [[16, 138, 177], [6, 215, 160], [255, 180, 60], [240, 71, 112]];
const PALETTE_DARK: [number, number, number][] = [[46, 178, 214], [6, 215, 160], [255, 209, 103], [240, 100, 140]];

interface Cell { x: number; y: number; k: number; t: number; c: number }

export function GridCursorBackground() {
  const [enabled, setEnabled] = useState(false);
  const staticRef = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const mq = window.matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
    const on = () => setEnabled(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const stat = staticRef.current, live = liveRef.current;
    if (!stat || !live) return;
    const sctx = stat.getContext("2d"), lctx = live.getContext("2d");
    if (!sctx || !lctx) return;
    let w = 0, h = 0, dpr = 1;
    const dark = () => document.documentElement.classList.contains("dark");

    const drawStatic = () => {
      sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sctx.clearRect(0, 0, w, h);
      const d = dark();
      sctx.lineWidth = 1;
      sctx.strokeStyle = d ? "rgba(140,184,199,0.07)" : "rgba(7,58,75,0.055)";
      sctx.beginPath();
      for (let x = 0; x <= w; x += CELL) { sctx.moveTo(x + 0.5, 0); sctx.lineTo(x + 0.5, h); }
      for (let y = 0; y <= h; y += CELL) { sctx.moveTo(0, y + 0.5); sctx.lineTo(w, y + 0.5); }
      sctx.stroke();
      // occasional "+" markers on grid intersections (deterministic pattern)
      sctx.strokeStyle = d ? "rgba(140,184,199,0.22)" : "rgba(7,58,75,0.16)";
      sctx.beginPath();
      for (let cx = 0; cx * CELL <= w; cx++) for (let cy = 0; cy * CELL <= h; cy++) {
        if ((cx * 7 + cy * 13) % 11 !== 0) continue;
        const x = cx * CELL + 0.5, y = cy * CELL + 0.5;
        sctx.moveTo(x - 4, y); sctx.lineTo(x + 5, y); sctx.moveTo(x, y - 4); sctx.lineTo(x, y + 5);
      }
      sctx.stroke();
    };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth; h = window.innerHeight;
      for (const c of [stat, live]) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); c.style.width = w + "px"; c.style.height = h + "px"; }
      drawStatic();
    };
    resize();
    let rz = 0;
    const onResize = () => { window.clearTimeout(rz); rz = window.setTimeout(resize, 120); };
    window.addEventListener("resize", onResize);
    const themeObs = new MutationObserver(drawStatic);
    themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    const cells = new Map<number, Cell>();
    let raf = 0, last: { x: number; y: number } | null = null, pending: { x: number; y: number } | null = null, queued = false;

    const light = (cx: number, cy: number, now: number, colorIdx: number) => {
      const r = Math.ceil(RADIUS);
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
        const dist = Math.hypot(dx, dy);
        if (dist > RADIUS) continue;
        const k = 1 - dist / (RADIUS + 0.4);
        const x = cx + dx, y = cy + dy, id = (x + 1000) * 4096 + (y + 1000);
        const e = cells.get(id);
        if (e) { if (k >= e.k * Math.max(0, 1 - (now - e.t) / FADE_MS)) { e.k = k; e.t = now; e.c = colorIdx; } }
        else cells.set(id, { x, y, k, t: now, c: colorIdx });
      }
    };

    const frame = (now: number) => {
      raf = 0;
      lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      lctx.clearRect(0, 0, w, h);
      const d = dark();
      const pal = d ? PALETTE_DARK : PALETTE;
      for (const [id, c] of cells) {
        const age = (now - c.t) / FADE_MS;
        if (age >= 1) { cells.delete(id); continue; }
        const a = c.k * (1 - age) * (1 - age); // ease-out fade
        const [r, g, b] = pal[c.c % pal.length]!;
        const x = c.x * CELL, y = c.y * CELL;
        lctx.fillStyle = `rgba(${r},${g},${b},${(a * 0.2).toFixed(3)})`;
        lctx.fillRect(x, y, CELL, CELL);
        lctx.strokeStyle = `rgba(${r},${g},${b},${(a * (d ? 0.75 : 0.6)).toFixed(3)})`;
        lctx.lineWidth = 1;
        lctx.strokeRect(x + 0.5, y + 0.5, CELL, CELL);
        if (a > 0.5) { // soft glow on the hottest cells
          lctx.shadowColor = `rgba(${r},${g},${b},${(a * 0.6).toFixed(3)})`; lctx.shadowBlur = 14;
          lctx.strokeRect(x + 0.5, y + 0.5, CELL, CELL); lctx.shadowBlur = 0;
        }
      }
      if (cells.size) raf = requestAnimationFrame(frame);
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };

    const flush = () => {
      queued = false;
      if (!pending) return;
      const now = performance.now();
      const colorIdx = Math.floor(now / 2500);
      const cx = Math.floor(pending.x / CELL), cy = Math.floor(pending.y / CELL);
      if (last) { // walk the segment so fast moves leave a continuous trail
        const lx = Math.floor(last.x / CELL), ly = Math.floor(last.y / CELL);
        const steps = Math.max(Math.abs(cx - lx), Math.abs(cy - ly));
        for (let i = 1; i < steps; i++) light(Math.round(lx + ((cx - lx) * i) / steps), Math.round(ly + ((cy - ly) * i) / steps), now - 8 * (steps - i), colorIdx);
      }
      light(cx, cy, now, colorIdx);
      last = pending; pending = null;
      kick();
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      pending = { x: e.clientX, y: e.clientY };
      if (!queued) { queued = true; requestAnimationFrame(flush); } // at most one update per frame
    };
    const onLeave = () => { last = null; pending = null; };
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("mouseleave", onLeave);
    window.addEventListener("blur", onLeave);
    return () => {
      cancelAnimationFrame(raf); window.clearTimeout(rz);
      window.removeEventListener("resize", onResize); window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("mouseleave", onLeave); window.removeEventListener("blur", onLeave);
      themeObs.disconnect();
    };
  }, [enabled]);

  if (!enabled) return null;
  // z-index -1: above the page background, below every in-flow / positioned element of the page
  return (
    <div aria-hidden data-grid-bg className="pointer-events-none fixed inset-0 -z-10 print:hidden">
      <canvas ref={staticRef} className="absolute inset-0" />
      <canvas ref={liveRef} className="absolute inset-0" />
    </div>
  );
}
