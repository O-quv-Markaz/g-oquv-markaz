"use client";

import { RotateCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { removeItem, sliceAt, spinWheel, wheelAngle } from "@/lib/game-core";
import { Button } from "@/components/ui/Button";
import { Confetti } from "./fx";
import { useKeys, type GameProps } from "./kit";
import { beep } from "./sound";

interface WheelGame { items: string[]; history: string[] }
const COLORS = ["#6c5ce7", "#ff6b6b", "#00b894", "#e1a900", "#0984e3", "#e84393", "#e17055", "#00a8a8"];

function slicePath(i: number, n: number) {
  const a0 = ((i / n) * 360 - 90) * (Math.PI / 180), a1 = (((i + 1) / n) * 360 - 90) * (Math.PI / 180);
  const p = (a: number) => `${(96 * Math.cos(a)).toFixed(3)} ${(96 * Math.sin(a)).toFixed(3)}`;
  return n === 1 ? "M0 -96 A96 96 0 1 1 -0.01 -96 Z" : `M0 0 L${p(a0)} A96 96 0 ${1 / n > 0.5 ? 1 : 0} 1 ${p(a1)} Z`;
}

/** Wheel: SPIN picks the result on the server-grade random (crypto), the wheel slows down onto exactly that slice. */
export function Wheel({ data, state, update, finish, finishing }: GameProps<WheelGame>) {
  const t = useTranslations("games");
  const remove = !!(data.config as { removeChosen?: boolean }).removeChosen;
  const [angle, setAngle] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<number | null>(null);
  const items = state.items;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  function spin() {
    if (spinning || items.length < 1) return;
    const idx = spinWheel(items.length);
    setResult(null); setSpinning(true); beep("spin");
    const to = wheelAngle(idx, items.length, angle);
    setAngle(to);
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setSpinning(false); setResult(sliceAt(to, items.length)); beep("win");
      update({ items, history: [...state.history, items[idx]!] });
    }, reduce ? 50 : 5200);
  }
  function next() {
    if (result === null) return;
    update({ items: removeItem(items, result, remove), history: state.history });
    setResult(null);
  }
  useKeys((k) => { if (k === " ") { if (result !== null) next(); else spin(); } });
  const n = items.length;
  const fontSize = n > 24 ? 5 : n > 14 ? 6.5 : n > 8 ? 8 : 10;
  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 lg:flex-row lg:gap-12">
      <div className="relative aspect-square w-full max-w-[min(70vh,90vw)]" data-testid="game-wheel">
        <div className="absolute left-1/2 top-0 z-10 h-0 w-0 -translate-x-1/2 border-x-[18px] border-t-[34px] border-x-transparent border-t-white drop-shadow-lg" aria-hidden />
        <svg viewBox="-100 -100 200 200" className="h-full w-full drop-shadow-2xl">
          <g data-testid="game-wheel-rot" data-angle={angle} style={{ transform: `rotate(${angle}deg)`, transition: spinning ? "transform 5s cubic-bezier(0.12, 0.6, 0.1, 1)" : "none", transformOrigin: "0 0" }}>
            {items.map((label, i) => {
              const c = ((i + 0.5) / n) * 360;
              return (
                <g key={`${i}-${label}`}>
                  <path d={slicePath(i, n)} fill={COLORS[i % COLORS.length]} stroke="#fff" strokeWidth="0.8" />
                  <text transform={`rotate(${c - 90}) translate(26,0)`} fill="#fff" fontSize={fontSize} fontWeight={800} dominantBaseline="middle">{label.length > 16 ? `${label.slice(0, 15)}…` : label}</text>
                </g>
              );
            })}
            {result !== null && !spinning && <path key={`${result}-${state.history.length}`} d={slicePath(result, n)} fill="#fff" className="g-flash" data-testid="game-wheel-flash" />}
          </g>
          <circle r="9" fill="#fff" />
        </svg>
      </div>
      <div className="flex max-w-xl flex-col items-center gap-5 text-center">
        {result !== null ? (
          <div className="space-y-4" data-testid="game-wheel-result">
            <Confetti n={30} />
            <p className="text-xl font-bold opacity-80">{t("play.wheelResult")}</p>
            <p className="font-display text-5xl font-extrabold leading-tight text-sun g-win lg:text-7xl">{items[result]}</p>
            <Button onClick={next} data-testid="game-wheel-next">{remove ? t("play.removeNext") : t("play.again")} <kbd className="rounded bg-black/20 px-2 text-sm">Space</kbd></Button>
          </div>
        ) : (
          <Button onClick={spin} disabled={spinning || n < 1} className="px-10 py-5 text-2xl" data-testid="game-spin"><RotateCw className="h-7 w-7" aria-hidden />{spinning ? t("play.spinning") : t("play.spin")}</Button>
        )}
        {n < 2 && !spinning && <p className="text-lg opacity-80">{t("play.wheelEmpty")}</p>}
        {state.history.length > 0 && <p className="text-sm opacity-75" data-testid="game-wheel-history">{t("play.history")}: {state.history.join(" · ")}</p>}
        <Button variant="ghost" onClick={finish} loading={finishing} data-testid="game-finish-match">{t("play.finish")}</Button>
      </div>
    </div>
  );
}
