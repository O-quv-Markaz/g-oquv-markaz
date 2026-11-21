"use client";

import { motion, type HTMLMotionProps } from "framer-motion";
import { cn } from "@/lib/utils";

type Variant = "primary" | "sun" | "ghost" | "pink";

const styles: Record<Variant, string> = {
  primary:
    "bg-gradient-to-b from-[#2fb0d6] to-primary text-white shadow-[inset_0_2px_2px_rgb(255_255_255/0.5),0_6px_0_#0a6c8a,0_14px_22px_-6px_rgb(16_138_177/0.55)]",
  sun: "bg-gradient-to-b from-[#ffe08f] to-sun text-deep shadow-[inset_0_2px_2px_rgb(255_255_255/0.7),0_6px_0_#d9a93f,0_14px_22px_-6px_rgb(217_169_63/0.55)]",
  pink: "bg-gradient-to-b from-[#ff6f92] to-pink text-white shadow-[inset_0_2px_2px_rgb(255_255_255/0.45),0_6px_0_#bf2f56,0_14px_22px_-6px_rgb(240_71_112/0.5)]",
  ghost: "bg-surface text-ink shadow-soft hover:shadow-lift",
};

export function Button({
  variant = "primary",
  className,
  ...rest
}: { variant?: Variant } & HTMLMotionProps<"button">) {
  return (
    <motion.button
      whileHover={{ y: -2 }}
      whileTap={{ y: 4, scale: 0.98 }}
      transition={{ type: "spring", stiffness: 500, damping: 26 }}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-2xl px-6 py-3 font-display text-base font-semibold",
        "disabled:cursor-not-allowed disabled:opacity-60",
        styles[variant],
        className,
      )}
      {...rest}
    />
  );
}
