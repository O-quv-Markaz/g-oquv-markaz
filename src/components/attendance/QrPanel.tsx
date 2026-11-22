"use client";

import { Check, Copy, Download, Maximize2, Printer, RefreshCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { regenerateQrAction, setQrModeAction } from "@/app/actions/attendance-settings";
import { ConfirmDialog } from "@/components/admin/common";
import { Button } from "@/components/ui/Button";
import { ProgressRing } from "@/components/ui/motion";
import { Link, useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { QrCodeView, qrPng } from "./QrCodeView";

export interface QrInfo { token: string; url: string; mode: "STATIC" | "ROTATING"; version: number; rotationSeconds: number; secondsLeft: number | null }

/** Polls the current center QR. In ROTATING mode it fetches a fresh code at every step boundary. */
export function useQrInfo(initial: QrInfo | null) {
  const [info, setInfo] = useState<QrInfo | null>(initial);
  const [left, setLeft] = useState<number | null>(initial?.secondsLeft ?? null);
  const load = useCallback(async () => {
    const r = await fetch("/api/attendance/qr-token", { cache: "no-store" }).catch(() => null);
    if (r?.ok) { const d = (await r.json()) as QrInfo; setInfo(d); setLeft(d.secondsLeft); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const id = setInterval(() => {
      setLeft((v) => (v === null ? v : Math.max(0, v - 1)));
    }, 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => { if (info?.mode === "ROTATING" && left !== null && left <= 0.5) void load(); }, [left, info?.mode, load]);
  useEffect(() => { const id = setInterval(load, 15_000); return () => clearInterval(id); }, [load]);
  return { info, left, reload: load };
}

export function QrPanel({ isAdmin, poster }: { isAdmin: boolean; poster: React.ReactNode }) {
  const t = useTranslations("att.qr");
  const router = useRouter();
  const { info, left, reload } = useQrInfo(null);
  const [confirm, setConfirm] = useState(false);
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (!info) return;
    try { await navigator.clipboard.writeText(info.url); } catch { /* clipboard blocked */ }
    setCopied(true); toast.success(t("copied")); setTimeout(() => setCopied(false), 1800);
  }
  async function download() {
    if (!info) return;
    const a = document.createElement("a");
    a.href = await qrPng(info.url); a.download = "attendance-qr.png"; a.click();
  }
  async function setMode(mode: "STATIC" | "ROTATING") {
    const r = await setQrModeAction(mode);
    if (r.ok) { toast.success(t("modeSaved")); await reload(); router.refresh(); }
  }

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,420px)_1fr]">
      <div className="card flex min-w-0 flex-col items-center gap-4 p-6 print:hidden" data-testid="qr-panel">
        {info ? (
          <>
            <QrCodeView value={info.url} size={340} label={t("title")} />
            {info.mode === "ROTATING" && left !== null && (
              <div className="flex items-center gap-3"><ProgressRing value={(left / info.rotationSeconds) * 100} size={44} stroke={6} color="rgb(var(--primary))" /><span className="font-display font-semibold">{t("secondsLeft", { n: Math.ceil(left) })}</span></div>
            )}
            <p className="text-center text-sm text-muted">{t("scanHint")}</p>
            <p className="max-w-full break-all rounded-xl bg-surface-2 px-3 py-2 text-center text-xs text-muted ring-1 ring-line" data-testid="qr-url">{info.url}</p>
            <p className="text-xs text-muted">{t("version", { n: info.version })}</p>
          </>
        ) : <div className="aspect-square w-full max-w-[340px] animate-pulse rounded-3xl bg-line/60" aria-label={t("loading")} />}
      </div>

      <div className="min-w-0 space-y-5 print:hidden">
        <div className="card flex flex-wrap gap-2 p-5">
          <Button type="button" onClick={() => window.print()} data-testid="print-poster"><Printer className="h-5 w-5" />{t("print")}</Button>
          <Button type="button" variant="ghost" onClick={download} data-testid="download-png"><Download className="h-5 w-5" />{t("download")}</Button>
          <Button type="button" variant="ghost" onClick={copy} data-testid="copy-link">{copied ? <Check className="h-5 w-5" /> : <Copy className="h-5 w-5" />}{t("copy")}</Button>
          <Link href="/qr-display" data-testid="display-mode"><Button type="button" variant="sun"><Maximize2 className="h-5 w-5" />{t("display")}</Button></Link>
        </div>

        {isAdmin && info && (
          <div className="card space-y-4 p-5">
            <h2 className="text-xl font-semibold">{t("mode")}</h2>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-3" role="radiogroup" aria-label={t("mode")}>
              {(["STATIC", "ROTATING"] as const).map((m) => (
                <button key={m} type="button" role="radio" aria-checked={info.mode === m} onClick={() => info.mode !== m && void setMode(m)} data-testid={`mode-${m}`}
                  className={cn("rounded-2xl p-4 text-left ring-1 transition-colors", info.mode === m ? "bg-primary/10 ring-2 ring-primary" : "bg-surface-2 ring-line hover:bg-surface")}>
                  <p className="font-display text-lg font-semibold">{t(m === "STATIC" ? "static" : "rotating")}</p>
                  <p className="mt-1 text-sm text-muted">{m === "STATIC" ? t("staticHelp") : t("rotatingHelp", { n: info.rotationSeconds })}</p>
                </button>
              ))}
            </div>
            <Button type="button" variant="pink" onClick={() => setConfirm(true)} data-testid="regenerate"><RefreshCcw className="h-5 w-5" />{t("regenerate")}</Button>
          </div>
        )}
      </div>

      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} danger title={t("regenTitle")} text={t("regenText")} confirmLabel={t("regenConfirm")}
        onConfirm={async () => { const r = await regenerateQrAction(); setConfirm(false); if (r.ok) { toast.success(t("regenDone")); await reload(); router.refresh(); } }} />
      {/* A4 poster: only visible when printing */}
      <div className="print-only">{info && poster}</div>
    </div>
  );
}
