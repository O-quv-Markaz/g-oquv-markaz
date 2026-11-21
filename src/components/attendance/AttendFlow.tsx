"use client";

import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, ArrowRight, Check, Loader2, MapPin, ScanLine, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { Mascot, type Mood } from "@/components/brand/Mascot";
import { Button } from "@/components/ui/Button";
import { Link, useRouter } from "@/i18n/navigation";
import { weekdayName } from "@/lib/weekday";
import { weekdayOfKey } from "@/lib/schedule";
import { cn } from "@/lib/utils";

interface LessonInfo { groupId: string; groupName: string; scheduleId: string; dateKey: string; startTime: string; endTime: string; key: string }
type Api =
  | { ok: true; kind: "checkin" | "checkout" | "checkout_only"; at: string; lesson: LessonInfo; lateMinutes: number; warning: null | "location_pending" | "no_checkin" }
  | { ok: true; kind: "already"; what: "checkin" | "checkout" | "manual"; at: string | null; lesson: LessonInfo }
  | { ok: false; code: "no_lesson"; next: (LessonInfo & { startsAt: string }) | null }
  | { ok: false; code: "choose"; options: { lesson: LessonInfo; action: "checkin" | "checkout" | "checkout_only" }[] }
  | { ok: false; code: "location_outside" | "location_unavailable" | "location_low_accuracy"; distanceMeters: number | null; radiusMeters: number }
  | { ok: false; code: string; retryAfterSec?: number };

type Stage = "checking" | "location" | "locating" | "recording" | "done";
type Geo = { lat?: number; lng?: number; accuracy?: number; denied?: boolean };

const TZ_OFFSET = 5 * 3600_000;
const hhmm = (iso: string) => { const d = new Date(new Date(iso).getTime() + TZ_OFFSET); return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };

export function AttendFlow({ token, geofenceMode, centerConfigured, windows }: { token: string | null; geofenceMode: "OFF" | "FLAG" | "ENFORCE"; centerConfigured: boolean; windows: { open: number; close: number } }) {
  const t = useTranslations("att.attend");
  const locale = useLocale();
  const router = useRouter();
  const needsLocation = geofenceMode !== "OFF" && centerConfigured;
  const [stage, setStage] = useState<Stage>("checking");
  const [result, setResult] = useState<Api | null>(null);
  const geo = useRef<Geo | null>(null);
  const started = useRef(false);

  const submit = useCallback(async (g: Geo, choice?: string) => {
    if (!token) return;
    setStage("recording");
    const res = await fetch("/api/attendance/scan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, ...g, ...(choice ? { choice } : {}) }) }).catch(() => null);
    const data = (res ? await res.json().catch(() => null) : null) as Api | null;
    const out: Api = data ?? { ok: false, code: "generic" };
    // the one-time link is cleaned from the address bar as soon as the server answered (unless the student still has to choose)
    if (!(out.ok === false && out.code === "choose")) window.history.replaceState(null, "", window.location.pathname);
    setResult(out);
    setStage("done");
  }, [token]);

  const locate = useCallback(() => {
    setStage("locating");
    if (!("geolocation" in navigator)) { geo.current = { denied: true }; void submit(geo.current); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => { geo.current = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }; void submit(geo.current); },
      () => { geo.current = { denied: true }; void submit(geo.current); },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 },
    );
  }, [submit]);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    const go = async () => {
      await new Promise((r) => setTimeout(r, 900)); // step 1: "Checking your QR" (the server verifies it with the scan)
      if (!needsLocation) return void submit({});
      // already allowed before: no need to ask again
      try {
        const perm = await navigator.permissions?.query({ name: "geolocation" as PermissionName });
        if (perm?.state === "granted") return locate();
      } catch { /* permissions API not available */ }
      setStage("location");
    };
    void go();
  }, [token, needsLocation, submit, locate]);

  const mood: Mood = stage !== "done" ? "thinking" : result?.ok ? (result.kind === "already" ? "happy" : "celebrate") : "thinking";

  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden px-4 py-8">
      <div aria-hidden className="blob absolute -left-16 top-10 h-64 w-64 bg-sun" />
      <div aria-hidden className="blob absolute -right-16 bottom-10 h-72 w-72 bg-primary" style={{ animationDelay: "4s" }} />
      <div className="relative w-full max-w-md">
        <div className="mb-3 flex justify-center"><Mascot size={140} mood={mood} /></div>
        <div className="card p-6 text-center sm:p-8" aria-live="polite" data-testid="attend-card">
          <AnimatePresence mode="wait">
            {!token ? (
              <Panel key="no" tone="info" title={t("scanInApp")} text={t("noToken")}>
                <Link href="/scan"><Button type="button"><ScanLine className="h-5 w-5" />{t("scanInApp")}</Button></Link>
              </Panel>
            ) : stage === "checking" || stage === "recording" || stage === "locating" ? (
              <motion.div key="busy" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                <Loader2 className="mx-auto h-12 w-12 animate-spin text-primary" />
                <p className="mt-4 font-display text-2xl font-semibold" data-testid="attend-busy">{stage === "checking" ? t("checking") : stage === "locating" ? t("locationTitle") : t("recording")}</p>
                <Steps stage={stage} needsLocation={needsLocation} />
              </motion.div>
            ) : stage === "location" ? (
              <motion.div key="loc" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                <span className="mx-auto grid h-16 w-16 place-items-center rounded-3xl bg-primary/15 text-primary"><MapPin className="h-8 w-8" /></span>
                <h1 className="mt-4 text-2xl font-bold">{t("locationTitle")}</h1>
                <p className="mt-2 text-muted">{t("locationText")}</p>
                <Steps stage="location" needsLocation />
                <div className="mt-6 flex flex-col gap-2">
                  <Button type="button" onClick={locate} data-testid="share-location"><MapPin className="h-5 w-5" />{t("share")}</Button>
                  {geofenceMode === "FLAG" && <Button type="button" variant="ghost" onClick={() => void submit({ denied: true })} data-testid="skip-location">{t("continueWithout")}</Button>}
                </div>
              </motion.div>
            ) : (
              result && <Result key="res" r={result} windows={windows} onChoose={(k) => void submit(geo.current ?? {}, k)} onRetry={() => { started.current = false; setStage("checking"); setResult(null); if (needsLocation) setStage("location"); else void submit({}); }} onDash={() => router.push("/dashboard")} />
            )}
          </AnimatePresence>
        </div>
      </div>
      <span className="sr-only" data-testid="attend-stage">{stage}</span>
      <span className="sr-only">{locale}</span>
    </main>
  );
}

function Steps({ stage, needsLocation }: { stage: Stage; needsLocation: boolean }) {
  const t = useTranslations("att.attend");
  const items = [{ k: "checking", label: t("checking") }, ...(needsLocation ? [{ k: "location", label: t("locationTitle") }] : []), { k: "recording", label: t("recording") }];
  const idx = stage === "checking" ? 0 : stage === "location" || stage === "locating" ? 1 : needsLocation ? 2 : 1;
  return (
    <ol className="mt-5 flex justify-center gap-2" aria-hidden>
      {items.map((it, i) => <li key={it.k} className={cn("h-2.5 w-10 rounded-full transition-colors", i < idx ? "bg-mint" : i === idx ? "animate-pulse bg-primary" : "bg-line")} />)}
    </ol>
  );
}

function Panel({ tone, title, text, children }: { tone: "info"; title: string; text?: string; children?: React.ReactNode }) {
  void tone;
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
      <h1 className="text-2xl font-bold">{title}</h1>
      {text && <p className="mt-2 text-muted">{text}</p>}
      <div className="mt-6 flex justify-center">{children}</div>
    </motion.div>
  );
}

function BigIcon({ tone }: { tone: "ok" | "warn" | "bad" }) {
  const color = tone === "ok" ? "bg-mint" : tone === "warn" ? "bg-sun" : "bg-pink";
  return (
    <motion.span initial={{ scale: 0, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 260, damping: 14 }} className={cn("mx-auto grid h-24 w-24 place-items-center rounded-full text-white shadow-clay", color)}>
      {tone === "ok" ? (
        <svg viewBox="0 0 24 24" className="h-14 w-14" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><motion.path d="M5 12.5l4.5 4.5L19 7.5" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: 0.25, duration: 0.5 }} /></svg>
      ) : tone === "warn" ? <AlertTriangle className="h-12 w-12 text-deep" /> : <X className="h-12 w-12" strokeWidth={3} />}
    </motion.span>
  );
}

function Result({ r, windows, onChoose, onRetry, onDash }: { r: Api; windows: { open: number; close: number }; onChoose: (key: string) => void; onRetry: () => void; onDash: () => void }) {
  const t = useTranslations("att.attend");
  const locale = useLocale();
  const wrap = (k: string, tone: "ok" | "warn" | "bad", title: string, body: React.ReactNode, actions: React.ReactNode, testid: string) => (
    <motion.div key={k} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} data-testid={testid} data-tone={tone}>
      <BigIcon tone={tone} />
      <h1 className="mt-5 text-3xl font-bold" data-testid="result-title">{title}</h1>
      <div className="mt-2 space-y-1.5 text-muted" data-testid="result-body">{body}</div>
      <div className="mt-6 flex flex-col gap-2">{actions}</div>
    </motion.div>
  );
  const dash = <Button type="button" onClick={onDash}>{t("toDashboard")} <ArrowRight className="h-5 w-5" /></Button>;
  const retry = <Button type="button" variant="ghost" onClick={onRetry}>{t("tryAgain")}</Button>;

  if (r.ok && r.kind === "already") {
    const msg = r.what === "manual" ? t("alreadyManual") : r.what === "checkin" ? t("alreadyIn", { time: r.at ? hhmm(r.at) : "" }) : t("alreadyOut", { time: r.at ? hhmm(r.at) : "" });
    return wrap("already", "warn", t("alreadyTitle"), <><p className="font-semibold text-ink">{r.lesson.groupName}</p><p>{msg}</p></>, dash, "result-already");
  }
  if (r.ok) {
    const isIn = r.kind === "checkin";
    const title = isIn ? t("checkinTitle") : r.kind === "checkout" ? t("checkoutTitle") : t("checkoutOnlyTitle");
    const tone = r.warning ? "warn" : "ok";
    return wrap(r.kind, tone, title, (
      <>
        <p className="font-display text-lg font-semibold text-ink">{t("at", { group: r.lesson.groupName, time: hhmm(r.at) })}</p>
        {isIn && (r.lateMinutes > 0 ? <p className="font-semibold text-coral" data-testid="late">{t("late", { n: r.lateMinutes })}</p> : <p className="font-semibold text-[#058a68] dark:text-mint">{t("onTime")}</p>)}
        {r.warning === "no_checkin" && <p>{t("checkoutOnlyText")}</p>}
        {r.warning === "location_pending" && <><p className="font-semibold text-ink" data-testid="pending">{t("pendingTitle")}</p><p>{t("pendingText")}</p></>}
      </>
    ), dash, `result-${r.kind}`);
  }
  if (r.code === "choose") {
    const c = r as Extract<Api, { code: "choose" }>;
    return (
      <motion.div key="choose" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} data-testid="result-choose">
        <h1 className="text-2xl font-bold">{t("chooseTitle")}</h1>
        <p className="mt-2 text-muted">{t("chooseText")}</p>
        <ul className="mt-5 space-y-2">
          {c.options.map((o) => (
            <li key={o.lesson.key}>
              <button type="button" onClick={() => onChoose(o.lesson.key)} data-testid="choose-option" className="flex w-full items-center gap-3 rounded-2xl bg-surface-2 p-4 text-left ring-1 ring-line transition-colors hover:bg-primary/10">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary text-white"><Check className="h-5 w-5" /></span>
                <span className="min-w-0"><span className="block truncate font-display font-semibold">{o.lesson.groupName}</span><span className="text-sm text-muted">{o.action === "checkin" ? t("optCheckin") : t("optCheckout")} · {o.lesson.startTime}–{o.lesson.endTime}</span></span>
              </button>
            </li>
          ))}
        </ul>
      </motion.div>
    );
  }
  if (r.code === "no_lesson") {
    const n = (r as Extract<Api, { code: "no_lesson" }>).next;
    return wrap("none", "bad", t("noLessonTitle"), (
      <>
        <p>{t("noLessonText", windows)}</p>
        <p className="font-semibold text-ink" data-testid="next-lesson">{n ? t("nextLesson", { group: n.groupName, day: weekdayName(locale, weekdayOfKey(n.dateKey), "long"), time: n.startTime }) : t("noNext")}</p>
      </>
    ), dash, "result-none");
  }
  const known = ["qr_invalid", "qr_malformed", "qr_revoked", "qr_expired", "location_outside", "location_unavailable", "location_low_accuracy", "rate_limited", "unauthorized", "bad_request"];
  const code = known.includes(r.code) ? r.code : "generic";
  const extra = r as { distanceMeters?: number | null; radiusMeters?: number };
  const retryable = code.startsWith("location") || code === "generic" || code === "rate_limited";
  const msg = (t as unknown as (k: string, v?: Record<string, unknown>) => string)(`e.${code}`, { distance: extra.distanceMeters ?? "?", radius: extra.radiusMeters ?? "?" });
  const title = t(code.startsWith("qr_") ? "etitle.qr" : code.startsWith("location") ? "etitle.location" : "etitle.generic");
  return wrap(code, "bad", title, <p>{msg}</p>, <>{retryable && retry}{dash}</>, `result-${code}`);
}
