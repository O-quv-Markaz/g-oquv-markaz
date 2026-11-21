"use client";

import { Camera, CameraOff, Loader2, RefreshCcw, ScanLine } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";

type Problem = null | "denied" | "noCamera" | "insecure" | "notOurs";

/** Extracts the token from the center's QR link. Anything else is "not our QR". */
export function tokenFromQrText(text: string): string | null {
  try {
    const u = new URL(text);
    if (!/^\/(?:(?:en|uz|ru)\/)?attend\/?$/.test(u.pathname)) return null;
    const k = u.searchParams.get("k");
    return k && /^[sr]\d{1,12}\.[A-Za-z0-9_-]{22}$/.test(k) ? k : null;
  } catch {
    return null;
  }
}

export function QrScanner() {
  const t = useTranslations("att.scan");
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const controls = useRef<{ stop: () => void } | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [index, setIndex] = useState(0);
  const [running, setRunning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<Problem>(null);
  const handled = useRef(false);

  const stop = useCallback(() => { controls.current?.stop(); controls.current = null; setRunning(false); }, []);
  useEffect(() => stop, [stop]);

  const start = useCallback(async (deviceIndex?: number) => {
    stop();
    setProblem(null);
    if (typeof window === "undefined" || !window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return setProblem("insecure");
    setStarting(true);
    try {
      const { BrowserQRCodeReader } = await import("@zxing/browser");
      // ask once so the labels of the cameras become available, then pick (preferably the back camera)
      const probe = await navigator.mediaDevices.getUserMedia({ video: true });
      probe.getTracks().forEach((tr) => tr.stop());
      const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
      if (!all.length) { setProblem("noCamera"); return; }
      setDevices(all);
      let i = deviceIndex ?? index;
      if (deviceIndex === undefined) { const back = all.findIndex((d) => /back|rear|environment/i.test(d.label)); i = back >= 0 ? back : all.length - 1; }
      i = ((i % all.length) + all.length) % all.length;
      setIndex(i);
      handled.current = false;
      const reader = new BrowserQRCodeReader();
      controls.current = await reader.decodeFromVideoDevice(all[i]!.deviceId, video.current!, (result) => {
        if (!result || handled.current) return;
        const token = tokenFromQrText(result.getText());
        if (!token) { setProblem("notOurs"); return; }
        handled.current = true;
        stop();
        router.push(`/attend?k=${encodeURIComponent(token)}`);
      });
      setRunning(true);
    } catch (e) {
      const name = (e as { name?: string })?.name;
      setProblem(name === "NotAllowedError" || name === "SecurityError" ? "denied" : name === "NotFoundError" || name === "OverconstrainedError" || name === "NotReadableError" ? "noCamera" : "noCamera");
    } finally {
      setStarting(false);
    }
  }, [index, router, stop]);

  return (
    <div className="mx-auto max-w-lg">
      <div className="relative aspect-square overflow-hidden rounded-tile bg-deep shadow-lift" data-testid="scanner">
        <video ref={video} className="h-full w-full object-cover" muted playsInline />
        {!running && (
          <div className="absolute inset-0 grid place-items-center bg-gradient-to-br from-primary/60 to-deep p-6 text-center text-white">
            <div>
              {problem === "denied" || problem === "noCamera" || problem === "insecure" ? <CameraOff className="mx-auto h-14 w-14" /> : <Camera className="mx-auto h-14 w-14" />}
              <p className="mt-3 font-display text-xl font-semibold">{t("title")}</p>
              <p className="mt-1 text-white/85">{t("hint")}</p>
            </div>
          </div>
        )}
        {running && (
          <>
            <div className="pointer-events-none absolute inset-8 rounded-3xl border-4 border-white/80" />
            <div className="pointer-events-none absolute inset-x-10 top-1/2 h-0.5 animate-pulse bg-mint shadow-[0_0_14px_rgb(var(--mint))]" />
          </>
        )}
      </div>

      {problem && (
        <p role="alert" data-testid={`scan-${problem}`} className="mt-4 rounded-2xl bg-pink/10 px-4 py-3 font-semibold text-pink">
          {problem === "notOurs" ? t("notOurs") : problem === "denied" ? t("denied") : problem === "insecure" ? t("insecure") : t("noCamera")}
        </p>
      )}
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {!running ? (
          <Button type="button" onClick={() => void start()} disabled={starting} data-testid="start-camera">
            {starting ? <Loader2 className="h-5 w-5 animate-spin" /> : <ScanLine className="h-5 w-5" />}{starting ? t("starting") : t("start")}
          </Button>
        ) : (
          <>
            <p className="flex w-full items-center justify-center gap-2 text-sm text-muted"><Loader2 className="h-4 w-4 animate-spin" />{t("scanning")}</p>
            {devices.length > 1 && <Button type="button" variant="ghost" onClick={() => void start(index + 1)}><RefreshCcw className="h-4 w-4" />{t("switch")}</Button>}
          </>
        )}
      </div>
      <p className="mt-5 rounded-2xl bg-primary/10 px-4 py-3 text-center text-sm font-semibold text-primary">{t("phoneHint")}</p>
    </div>
  );
}
