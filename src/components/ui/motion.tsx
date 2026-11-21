"use client";

import {
  animate,
  motion,
  useInView,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type HTMLMotionProps,
} from "framer-motion";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useScrollRoot } from "./scroll-root";

const ease = [0.22, 1, 0.36, 1] as const;

/** Staggered scroll-reveal container; children use <Item/>. */
export function Stagger({
  children,
  className,
  delay = 0,
  gap = 0.08,
  ...rest
}: { children: ReactNode; className?: string; delay?: number; gap?: number } & Omit<
  HTMLMotionProps<"div">,
  "children" | "className"
>) {
  const root = useScrollRoot();
  return (
    <motion.div
      className={className}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, margin: "-60px", root }}
      variants={{ hidden: {}, show: { transition: { staggerChildren: gap, delayChildren: delay } } }}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

export function Item({
  children,
  className,
  ...rest
}: { children: ReactNode; className?: string } & Omit<HTMLMotionProps<"div">, "children" | "className">) {
  return (
    <motion.div
      className={className}
      variants={{
        hidden: { opacity: 0, y: 22, scale: 0.98 },
        show: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.6, ease } },
      }}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

/** Card that lifts and tilts toward the pointer. */
export function TiltCard({
  children,
  className,
  max = 6,
}: {
  children: ReactNode;
  className?: string;
  max?: number;
}) {
  const reduce = useReducedMotion();
  const rx = useSpring(0, { stiffness: 220, damping: 18 });
  const ry = useSpring(0, { stiffness: 220, damping: 18 });
  return (
    <motion.div
      style={{ rotateX: rx, rotateY: ry, transformPerspective: 900 }}
      whileHover={reduce ? undefined : { y: -6 }}
      transition={{ type: "spring", stiffness: 300, damping: 20 }}
      onPointerMove={(e) => {
        if (reduce) return;
        const r = e.currentTarget.getBoundingClientRect();
        ry.set(((e.clientX - r.left) / r.width - 0.5) * max * 2);
        rx.set(-((e.clientY - r.top) / r.height - 0.5) * max * 2);
      }}
      onPointerLeave={() => {
        rx.set(0);
        ry.set(0);
      }}
      className={cn("transition-shadow duration-300 hover:shadow-lift", className)}
    >
      {children}
    </motion.div>
  );
}

/** Counts up once when scrolled into view. */
export function AnimatedNumber({
  value,
  duration = 1.4,
  className,
  format = (n: number) => Math.round(n).toLocaleString("en-US").replace(/,/g, " "),
}: {
  value: number;
  duration?: number;
  className?: string;
  format?: (n: number) => string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const root = useScrollRoot();
  const inView = useInView(ref, { once: true, root });
  const reduce = useReducedMotion();
  const mv = useMotionValue(0);
  const text = useTransform(mv, (n) => format(n));
  const [out, setOut] = useState(format(reduce ? value : 0));

  useEffect(() => text.on("change", setOut), [text]);
  useEffect(() => {
    if (!inView) return;
    if (reduce) {
      mv.set(value);
      return;
    }
    const c = animate(mv, value, { duration, ease });
    return () => c.stop();
  }, [inView, value, duration, reduce, mv]);

  return (
    <span ref={ref} className={className}>
      {out}
    </span>
  );
}

export function ProgressRing({
  value,
  size = 132,
  stroke = 14,
  color = "rgb(var(--primary))",
  children,
}: {
  value: number; // 0..100
  size?: number;
  stroke?: number;
  color?: string;
  children?: ReactNode;
}) {
  const root = useScrollRoot();
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--line))" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          whileInView={{ strokeDashoffset: c * (1 - value / 100) }}
          viewport={{ once: true, root }}
          transition={{ duration: 1.4, ease, delay: 0.2 }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  );
}

export function ProgressBar({
  value,
  color = "rgb(var(--primary))",
  className,
}: {
  value: number;
  color?: string;
  className?: string;
}) {
  const root = useScrollRoot();
  return (
    <div className={cn("h-3 overflow-hidden rounded-full bg-line/70", className)}>
      <motion.div
        className="h-full rounded-full"
        style={{ background: color }}
        initial={{ width: 0 }}
        whileInView={{ width: `${value}%` }}
        viewport={{ once: true, root }}
        transition={{ duration: 1.1, ease, delay: 0.15 }}
      />
    </div>
  );
}

/** Soft organic blob that floats in the background. */
export function Blob({
  className,
  color = "rgb(var(--primary))",
  delay = 0,
}: {
  className?: string;
  color?: string;
  delay?: number;
}) {
  return (
    <div
      aria-hidden
      className={cn("blob pointer-events-none absolute -z-10", className)}
      style={{ background: color, animationDelay: `${delay}s` }}
    />
  );
}

export function Floaty({
  children,
  className,
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <div className={cn("animate-float", className)} style={{ animationDelay: `${delay}s` }}>
      {children}
    </div>
  );
}
