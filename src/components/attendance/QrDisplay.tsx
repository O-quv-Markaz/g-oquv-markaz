"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Mascot } from "@/components/brand/Mascot";
import { ProgressRing } from "@/components/ui/motion";
import { Link } from "@/i18n/navigation";
import { QrCodeView } from "./QrCodeView";
import { useQrInfo } from "./QrPanel";

/** Full-screen display for a tablet or TV: a fixed code, or a rotating code with a countdown ring. */
export function QrDisplay({ brandName }: { brandName: string }) {
  const t = useTranslations("att.qr");
  const { info, left } = useQrInfo(null);
  return (
    <main className="fixed inset-0 z-50 grid place-items-center overflow-hidden bg-gradient-to-br from-[#e4f6fc] via-[#d6f0f9] to-[#fff4d6] p-4 text-deep dark:from-[#031a24] dark:via-[#05303f] dark:to-[#073A4B] dark:text-white" data-testid="qr-display">
      <div aria-hidden className="blob absolute -left-20 top-0 h-80 w-80 bg-sun" />
      <div aria-hidden className="blob absolute -right-20 bottom-0 h-96 w-96 bg-primary" style={{ animationDelay: "5s" }} />
      <Link href="/admin/attendance/qr" aria-label={t("close")} className="absolute right-4 top-4 z-10 grid h-12 w-12 place-items-center rounded-2xl bg-surface text-ink shadow-soft hover:shadow-lift"><X className="h-6 w-6" /></Link>
      <div className="relative flex w-full max-w-3xl flex-col items-center gap-5 text-center">
        <div className="flex items-center gap-4"><Mascot size={96} mood="happy" /><div className="text-left"><p className="font-display text-4xl font-bold sm:text-5xl">{brandName}</p><p className="font-display text-xl font-semibold opacity-80 sm:text-2xl">{t("scanToCheck")}</p></div></div>
        {info ? (
          <>
            <QrCodeView value={info.url} size={Math.min(560, typeof window === "undefined" ? 520 : Math.floor(Math.min(window.innerWidth - 48, window.innerHeight - 280, 560)))} label={t("scanToCheck")} />
            {info.mode === "ROTATING" && left !== null && (
              <div className="flex items-center gap-4" data-testid="display-countdown">
                <ProgressRing value={(left / info.rotationSeconds) * 100} size={64} stroke={8} color="rgb(var(--primary))" />
                <span className="font-display text-2xl font-semibold">{t("secondsLeft", { n: Math.ceil(left) })}</span>
              </div>
            )}
          </>
        ) : <div className="aspect-square w-full max-w-[420px] animate-pulse rounded-3xl bg-white/60" />}
      </div>
    </main>
  );
}
