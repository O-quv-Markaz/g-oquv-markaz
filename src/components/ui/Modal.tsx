"use client";

import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, type ReactNode } from "react";
import { lockScroll } from "@/lib/scroll";
import { cn } from "@/lib/utils";

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const t = useTranslations("common");
  const ref = useRef<HTMLDivElement>(null);
  // Callers pass a new inline onClose on every render. If the effect depended on it, every keystroke (which re-renders the parent)
  // would re-run it and call .focus() on the dialog, stealing focus from the input being typed in. Keep it in a ref instead.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus(); // an autoFocus input inside keeps its focus
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    document.addEventListener("keydown", onKey);
    const unlock = lockScroll();
    return () => { document.removeEventListener("keydown", onKey); unlock(); prev?.focus(); };
  }, [open]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[60] grid place-items-center p-3" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-deep/60 backdrop-blur-sm" onClick={onClose} aria-hidden />
          <motion.div
            ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}
            initial={{ opacity: 0, y: 30, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 20, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 320, damping: 28 }}
            className={cn("relative max-h-[92dvh] w-full overflow-y-auto rounded-tile bg-bg p-5 shadow-lift outline-none sm:p-7", wide ? "max-w-4xl" : "max-w-xl")}
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-2xl font-bold">{title}</h2>
              <button onClick={onClose} aria-label={t("close")} className="grid h-10 w-10 place-items-center rounded-2xl bg-surface shadow-soft"><X className="h-5 w-5" /></button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
