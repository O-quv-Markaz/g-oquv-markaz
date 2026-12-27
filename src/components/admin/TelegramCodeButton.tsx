"use client";

import { Loader2, Send } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { issueLinkCodeAction } from "@/app/actions/receipts";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { CopyButton } from "./common";

/** The admin gets a one-time code (24 hours) that a person types into the Telegram bot to connect their account. Shown once, never stored in clear. */
export function TelegramCodeButton({ userId, name, compact }: { userId: string; name: string; compact?: boolean }) {
  const t = useTranslations("rcp.code");
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  async function issue() {
    setBusy(true);
    const r = await issueLinkCodeAction(userId);
    setBusy(false);
    if (r.ok) setCode({ code: r.code, expiresAt: r.expiresAt }); else toast.error(t("failed"));
  }
  return (
    <>
      {compact
        ? <button type="button" onClick={issue} disabled={busy} aria-label={t("button")} title={t("button")} className="inline-grid h-9 w-9 place-items-center rounded-xl text-primary hover:bg-primary/10" data-testid="tg-code-btn">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}</button>
        : <Button variant="ghost" type="button" onClick={issue} disabled={busy} data-testid="tg-code-btn">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{t("button")}</Button>}
      <Modal open={!!code} onClose={() => setCode(null)} title={t("title")}>
        <div className="space-y-4">
          <p className="text-sm text-muted">{t("text", { name })}</p>
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-surface-2 p-4 ring-1 ring-line">
            <span className="font-mono text-3xl font-bold tracking-[0.2em]" data-testid="tg-code">{code?.code}</span>
            <CopyButton value={code?.code ?? ""} />
          </div>
          <p className="text-sm text-muted">{t("expires", { time: code ? new Date(code.expiresAt).toLocaleString() : "" })}</p>
          <p className="rounded-2xl bg-sun/20 p-3 text-sm font-semibold text-[#8a6100] dark:text-sun">{t("warning")}</p>
          <div className="flex justify-end"><Button type="button" onClick={() => setCode(null)}>{t("close")}</Button></div>
        </div>
      </Modal>
    </>
  );
}
