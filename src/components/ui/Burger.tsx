"use client";

import { motion } from "framer-motion";
import { forwardRef } from "react";
import { cn } from "@/lib/utils";

/** Three lines that morph into an X. */
export const Burger = forwardRef<HTMLButtonElement, {
  open: boolean; onClick: () => void; label: string; controls?: string; className?: string;
}>(function Burger({ open, onClick, label, controls, className }, ref) {
  const spring = { type: "spring" as const, stiffness: 420, damping: 30 };
  const line = "absolute left-0 block h-[3px] w-full rounded-full bg-current";
  return (
    <button
      ref={ref} type="button" onClick={onClick} aria-label={label} aria-expanded={open} aria-controls={controls}
      className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-surface text-ink shadow-soft transition-shadow hover:shadow-lift", className)}
    >
      <span className="relative block h-[18px] w-[22px]" aria-hidden>
        <motion.span className={cn(line, "top-0")} animate={open ? { y: 7.5, rotate: 45 } : { y: 0, rotate: 0 }} transition={spring} />
        <motion.span className={cn(line, "top-[7.5px]")} animate={open ? { opacity: 0, scaleX: 0.2 } : { opacity: 1, scaleX: 1 }} transition={{ duration: 0.18 }} />
        <motion.span className={cn(line, "top-[15px]")} animate={open ? { y: -7.5, rotate: -45 } : { y: 0, rotate: 0 }} transition={spring} />
      </span>
    </button>
  );
});
