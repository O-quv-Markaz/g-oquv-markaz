"use client";

import { motion } from "framer-motion";
import { Check, ChevronLeft, ChevronRight, Copy, Loader2, Search, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { Mascot, type Mood } from "@/components/brand/Mascot";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { usePathname, useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { SelectInput, inputBase } from "@/components/forms/fields";

/* ---------- headings, empty states, badges ---------- */

export function PageHeader({ title, subtitle, actions, back }: { title: string; subtitle?: string; actions?: ReactNode; back?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {back}
        <h1 className="text-balance text-3xl font-bold sm:text-4xl">{title}</h1>
        {subtitle && <p className="mt-1 text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({ title, text, action, mood = "thinking", compact }: { title: string; text?: string; action?: ReactNode; mood?: Mood; compact?: boolean }) {
  return (
    <div className={cn("card flex flex-col items-center px-6 text-center", compact ? "py-8" : "py-12")}>
      <Mascot size={compact ? 110 : 150} mood={mood} />
      <h2 className="mt-3 text-2xl font-semibold">{title}</h2>
      {text && <p className="mt-1 max-w-md text-muted">{text}</p>}
      {action && <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

const statusTone: Record<string, string> = {
  ACTIVE: "bg-mint/20 text-[#058a68] dark:text-mint",
  PLANNED: "bg-sun/30 text-[#8a6100] dark:text-sun",
  INACTIVE: "bg-coral/20 text-[#b24a22] dark:text-coral",
  ARCHIVED: "bg-line text-muted",
  LEFT: "bg-line text-muted",
  TRANSFERRED: "bg-primary/15 text-primary",
};
export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const t = useTranslations("status");
  return <span data-grow className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold", statusTone[status] ?? statusTone.ARCHIVED)}>{label ?? t(status as never)}</span>;
}

export const levelColor: Record<string, { bg: string; text: string; bar: string }> = {
  A1: { bg: "bg-mint/25", text: "text-[#058a68] dark:text-mint", bar: "rgb(var(--mint))" },
  A2: { bg: "bg-sun/35", text: "text-[#8a6100] dark:text-sun", bar: "rgb(var(--sun))" },
  B1: { bg: "bg-coral/25", text: "text-[#b24a22] dark:text-coral", bar: "rgb(var(--coral))" },
  B2: { bg: "bg-pink/20", text: "text-[#c22f58] dark:text-pink", bar: "rgb(var(--pink))" },
  C1: { bg: "bg-primary/20", text: "text-primary", bar: "rgb(var(--primary))" },
};
export function LevelBadge({ level }: { level: string | null }) {
  if (!level) return null;
  const c = levelColor[level] ?? levelColor.C1!;
  return <span className={cn("inline-flex items-center rounded-lg px-2 py-0.5 font-display text-sm font-bold", c.bg, c.text)}>{level}</span>;
}

/* ---------- URL-driven filters ---------- */

/** Reads and writes list filters in the URL. Changing any filter resets the page. */
export function useUrlFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const set = (patch: Record<string, string | undefined>, keepPage = false) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    if (!keepPage) next.delete("page");
    start(() => router.replace(`${pathname}${next.toString() ? `?${next}` : ""}`, { scroll: false }));
  };
  return { params, set, pending, clear: () => start(() => router.replace(pathname, { scroll: false })), hasAny: [...params.keys()].some((k) => k !== "page" && k !== "tab") };
}

export function SearchBox({ placeholder, param = "q" }: { placeholder: string; param?: string }) {
  const { params, set } = useUrlFilters();
  const [v, setV] = useState(params.get(param) ?? "");
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const id = setTimeout(() => set({ [param]: v.trim() || undefined }), 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v]);
  return (
    <label className="flex min-w-0 flex-1 basis-56 items-center gap-3 rounded-2xl bg-surface px-4 py-3 shadow-soft focus-within:ring-4 focus-within:ring-primary/30">
      <Search className="h-5 w-5 shrink-0 text-muted" aria-hidden />
      <input value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="w-full min-w-0 bg-transparent outline-none placeholder:text-muted" />
      {v && <button type="button" onClick={() => setV("")} aria-label="Clear" className="text-muted hover:text-ink"><X className="h-4 w-4" /></button>}
    </label>
  );
}

export function FilterSelect({ param, label, options, className }: { param: string; label: string; options: { value: string; label: string }[]; className?: string }) {
  const { params, set } = useUrlFilters();
  return (
    <SelectInput aria-label={label} value={params.get(param) ?? ""} onChange={(e) => set({ [param]: e.target.value || undefined })} className={cn("!w-auto min-w-40 !bg-surface !py-3 shadow-soft", className)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </SelectInput>
  );
}

export function ClearFilters() {
  const t = useTranslations("common");
  const { clear, hasAny } = useUrlFilters();
  if (!hasAny) return null;
  return <button type="button" onClick={clear} className="flex items-center gap-1.5 rounded-2xl px-3 py-3 font-display text-sm font-semibold text-primary hover:bg-primary/10"><X className="h-4 w-4" />{t("clearFilters")}</button>;
}

export function Pagination({ page, pages, total }: { page: number; pages: number; total: number }) {
  const t = useTranslations("common");
  const { set, pending } = useUrlFilters();
  return (
    <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted">{t("found", { n: total })} · {t("pageOf", { page, pages })}</p>
      <div className="flex gap-2">
        <Button variant="ghost" type="button" disabled={page <= 1 || pending} onClick={() => set({ page: String(page - 1) }, true)}><ChevronLeft className="h-4 w-4" />{t("previous")}</Button>
        <Button variant="ghost" type="button" disabled={page >= pages || pending} onClick={() => set({ page: String(page + 1) }, true)}>{t("nextPage")}<ChevronRight className="h-4 w-4" /></Button>
      </div>
    </div>
  );
}

/* ---------- dialogs ---------- */

export function ConfirmDialog({
  open, onClose, title, text, confirmLabel, danger, onConfirm,
}: { open: boolean; onClose: () => void; title: string; text: string; confirmLabel: string; danger?: boolean; onConfirm: () => Promise<void> | void }) {
  const t = useTranslations("common");
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} onClose={() => !busy && onClose()} title={title}>
      <p className="text-muted">{text}</p>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" type="button" onClick={onClose} disabled={busy}>{t("cancel")}</Button>
        <Button type="button" variant={danger ? "pink" : "primary"} disabled={busy} onClick={async () => { setBusy(true); try { await onConfirm(); } finally { setBusy(false); } }}>
          {busy && <Loader2 className="h-5 w-5 animate-spin" />}{confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

export function CopyButton({ value, label }: { value: string; label?: string }) {
  const t = useTranslations("common");
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try { await navigator.clipboard.writeText(value); } catch { /* clipboard blocked: user can still select the text */ }
        setDone(true); toast.success(t("copied")); setTimeout(() => setDone(false), 1800);
      }}
      aria-label={label ?? t("copy")}
      className="flex shrink-0 items-center gap-2 rounded-xl bg-primary px-3 py-2 font-display text-sm font-semibold text-white shadow-clay"
    >
      {done ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{done ? t("copied") : t("copy")}
    </button>
  );
}

/** Shows a generated password exactly once. It exists only in this component's props. */
export function TempPasswordModal({
  open, onClose, title, text, phone, password, labels,
}: { open: boolean; onClose: () => void; title: string; text: string; phone: string; password: string; labels: { phone: string; password: string; warning: string; close: string } }) {
  return (
    <Modal open={open} onClose={() => { /* must be closed with the explicit button */ }} title={title}>
      <p className="text-muted">{text}</p>
      <dl className="mt-4 space-y-3">
        <div className="rounded-2xl bg-surface-2 p-4 ring-1 ring-line">
          <dt className="text-sm font-semibold text-muted">{labels.phone}</dt>
          <dd className="mt-1 font-display text-lg font-semibold" data-testid="temp-phone">{phone}</dd>
        </div>
        <div className="rounded-2xl bg-sun/20 p-4 ring-1 ring-sun/50">
          <dt className="text-sm font-semibold text-muted">{labels.password}</dt>
          <dd className="mt-1 flex items-center justify-between gap-3">
            <code className="select-all break-all font-mono text-2xl font-bold tracking-wider" data-testid="temp-password">{password}</code>
            <CopyButton value={password} />
          </dd>
        </div>
      </dl>
      <p className="mt-4 rounded-2xl bg-pink/10 px-4 py-3 text-sm font-semibold text-pink">{labels.warning}</p>
      <div className="mt-5 flex justify-end">
        <Button type="button" onClick={onClose} data-testid="temp-close">{labels.close}</Button>
      </div>
    </Modal>
  );
}

export function Section({ title, children, className, action }: { title?: string; children: ReactNode; className?: string; action?: ReactNode }) {
  return (
    <motion.section initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }} className={cn("card p-5 sm:p-6", className)}>
      {(title || action) && <div className="mb-4 flex flex-wrap items-center justify-between gap-2">{title && <h2 className="text-xl font-semibold">{title}</h2>}{action}</div>}
      {children}
    </motion.section>
  );
}

export { inputBase };
