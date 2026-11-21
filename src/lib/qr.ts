import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Center QR tokens. One QR for the whole center; it contains no personal data.
 *   STATIC   "s<version>.<mac>"  valid until an admin regenerates the QR (version + 1).
 *   ROTATING "r<step>.<mac>"     step = floor(unixSeconds / rotationSeconds); the current step and
 *                                the 2 previous ones are accepted (time to open the page).
 * The MAC is HMAC-SHA256 over a mode-specific string, truncated to 22 base64url chars (132 bits).
 */
export type QrMode = "STATIC" | "ROTATING";
export interface QrConfig { mode: QrMode; version: number; rotationSeconds: number }
export type QrFailure = "malformed" | "invalid" | "revoked" | "expired";
export type QrVerdict = { ok: true } | { ok: false; reason: QrFailure };

export const ROTATION_GRACE_STEPS = 2;
const TOKEN_RE = /^([sr])(\d{1,12})\.([A-Za-z0-9_-]{22})$/;

function secret(): string {
  const s = process.env.QR_SECRET;
  if (!s || s.length < 16) throw new Error("QR_SECRET is missing or too short (use at least 16 characters).");
  return s;
}
const mac = (data: string) => createHmac("sha256", secret()).update(data).digest("base64url").slice(0, 22);
const staticData = (version: number) => `static:${version}`;
const rotData = (seconds: number, step: number) => `rot:${seconds}:${step}`;

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export const rotationStep = (nowMs: number, seconds: number) => Math.floor(nowMs / 1000 / seconds);

export function createToken(cfg: QrConfig, nowMs: number): string {
  if (cfg.mode === "ROTATING") {
    const step = rotationStep(nowMs, cfg.rotationSeconds);
    return `r${step}.${mac(rotData(cfg.rotationSeconds, step))}`;
  }
  return `s${cfg.version}.${mac(staticData(cfg.version))}`;
}

export function verifyToken(token: string, cfg: QrConfig, nowMs: number): QrVerdict {
  const m = TOKEN_RE.exec(token ?? "");
  if (!m) return { ok: false, reason: "malformed" };
  const kind = m[1]!, n = Number(m[2]), given = m[3]!;

  if (kind === "s") {
    if (!safeEqual(given, mac(staticData(n)))) return { ok: false, reason: "invalid" };
    // authentic, but replaced by a newer version or by rotating mode
    if (cfg.mode !== "STATIC" || n !== cfg.version) return { ok: false, reason: "revoked" };
    return { ok: true };
  }
  // rotating token: the MAC depends on the rotation length currently configured
  if (!safeEqual(given, mac(rotData(cfg.rotationSeconds, n)))) return { ok: false, reason: "invalid" };
  if (cfg.mode !== "ROTATING") return { ok: false, reason: "revoked" };
  const current = rotationStep(nowMs, cfg.rotationSeconds);
  if (n > current) return { ok: false, reason: "invalid" }; // from the future
  if (current - n > ROTATION_GRACE_STEPS) return { ok: false, reason: "expired" };
  return { ok: true };
}

/** Seconds until the current rotating token stops being the newest one. */
export function secondsToNextStep(nowMs: number, seconds: number): number {
  return Math.max(0, (rotationStep(nowMs, seconds) + 1) * seconds - nowMs / 1000);
}
