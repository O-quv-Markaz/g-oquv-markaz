"use client";
/* eslint-disable @next/next/no-img-element -- the QR is a data: URL generated on the server */

import { Check, Copy, Loader2, Send, Unlink } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { guardianStatusAction, simulateOwnVerifyAction, startGuardianAction, startVerifyAction, unlinkOwnAction, verifyStatusAction } from "@/app/actions/telegram";
import { Button } from "@/components/ui/Button";

interface Start { link: string; qr: string; expiresAt: string; simulated: boolean; bot: string }
type Props = { mode: "self"; verified: boolean; linked: boolean; onLinked?: () => void; devHelper?: boolean } | { mode: "guardian"; studentId: string; linkedCount: number; hasGuardianPhone: boolean; onLinked?: () => void };

/** Deep link + QR for the Telegram flows. Polls until the bot reports success, then calls onLinked (the page continues by itself). */
export function LinkPanel(p: Props) {
  const t = useTranslations("tg");
  const [start, setStart] = useState<Start | null>(null), [busy, setBusy] = useState(false), [done, setDone] = useState(false), [err, setErr] = useState("");
  const [state, setState] = useState(p.mode === "self" ? { verified: p.verified, linked: p.linked } : { verified: p.linkedCount > 0, linked: p.linkedCount > 0 });
  const onLinked = useRef(p.onLinked); onLinked.current = p.onLinked;
  const studentId = p.mode === "guardian" ? p.studentId : "";
  const baseCount = p.mode === "guardian" ? p.linkedCount : 0;

  const poll = useCallback(async () => {
    if (p.mode === "self") { const s = await verifyStatusAction(); if (s?.verified && s.linked) { setState({ verified: true, linked: true }); setDone(true); setStart(null); onLinked.current?.(); } }
    else { const s = await guardianStatusAction(studentId); if (s && s.linked > baseCount) { setState({ verified: true, linked: true }); setDone(true); setStart(null); onLinked.current?.(); } }
  }, [p.mode, studentId, baseCount]);
  useEffect(() => { if (!start) return; const i = setInterval(() => void poll(), 2500); return () => clearInterval(i); }, [start, poll]);

  async function begin() {
    setBusy(true); setErr("");
    const r = p.mode === "self" ? await startVerifyAction() : await startGuardianAction(studentId);
    setBusy(false);
    if (!r.ok) { setErr(r.code); return; }
    setStart({ link: r.link, qr: r.qr, expiresAt: r.expiresAt, simulated: r.simulated, bot: r.bot }); setDone(false);
  }
  async function unlink() { setBusy(true); await unlinkOwnAction(); setBusy(false); setState({ verified: state.verified, linked: false }); toast.success(t("unlinked")); onLinked.current?.(); }
  const label = p.mode === "self" ? (state.linked ? t("self.relink") : t("self.verify")) : p.hasGuardianPhone ? (state.linked ? t("guardian.again") : t("guardian.connect")) : t("guardian.noPhone");

  return (
    <div className="space-y-3" data-testid={p.mode === "self" ? "tg-self" : "tg-guardian"}>
      {p.mode === "self" ? (
        <p className="flex items-center gap-2 text-sm" data-testid="tg-state">
          {state.linked ? <><Check className="h-4 w-4 text-[#0f7a4f]" aria-hidden /><span className="font-semibold">{t("self.linked")}</span></> : <span className="text-muted">{t("self.notLinked")}</span>}
          {state.verified && <span className="rounded-full bg-mint/25 px-2 py-0.5 text-xs font-bold text-[#0f7a4f]" data-testid="tg-verified">{t("self.verifiedBadge")}</span>}
        </p>
      ) : <p className="text-sm text-muted" data-testid="tg-state">{state.linked ? t("guardian.linked") : t("guardian.notLinked")}</p>}
      {done && <p className="rounded-2xl bg-mint/20 p-3 text-sm font-semibold text-[#0f7a4f]" role="status" data-testid="tg-done">{t("connected")}</p>}
      {err && <p className="text-sm text-pink" role="alert" data-testid="tg-error">{t(`err.${err}` as never)}</p>}
      {!start ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={begin} disabled={busy || (p.mode === "guardian" && !p.hasGuardianPhone)} data-testid="tg-start">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{label}</Button>
          {p.mode === "self" && state.linked && <Button type="button" variant="ghost" onClick={unlink} disabled={busy} data-testid="tg-unlink"><Unlink className="h-4 w-4" />{t("self.unlink")}</Button>}
        </div>
      ) : (
        <div className="grid gap-4 rounded-2xl bg-surface-2 p-4 sm:grid-cols-[auto_1fr]" data-testid="tg-panel">
          <img src={start.qr} alt={t("qrAlt")} width={168} height={168} className="mx-auto rounded-xl bg-white p-1" data-testid="tg-qr" />
          <div className="min-w-0 space-y-2 text-sm">
            <p>{p.mode === "self" ? t("steps.self", { bot: start.bot }) : t("steps.guardian", { bot: start.bot })}</p>
            <a href={start.link} target="_blank" rel="noreferrer" className="block break-all font-semibold text-primary underline" data-testid="tg-link">{start.link}</a>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="ghost" onClick={() => { void navigator.clipboard?.writeText(start.link); toast.success(t("copied")); }}><Copy className="h-4 w-4" />{t("copy")}</Button>
              <span className="flex items-center gap-1 text-muted"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />{t("waiting")}</span>
            </div>
            <p className="text-xs text-muted">{t("expires")}</p>
            {start.simulated && <p className="rounded-xl bg-sun/25 p-2 text-xs text-[#8a6100]" data-testid="tg-sim-note">{t("simNote")}</p>}
            {start.simulated && p.mode === "self" && p.devHelper && <Button type="button" variant="sun" onClick={async () => { await simulateOwnVerifyAction(start.link.split("start=")[1]); void poll(); }} data-testid="tg-dev-verify">{t("devVerify")}</Button>}
          </div>
        </div>
      )}
    </div>
  );
}
