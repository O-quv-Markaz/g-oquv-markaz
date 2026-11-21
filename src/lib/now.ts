/**
 * The only place the server asks "what time is it?". Every attendance function receives `now` as a
 * parameter, never the client's clock. For testing, APP_FAKE_NOW (or the dev-only /api/dev/now route)
 * freezes the clock. Both are ignored in production.
 */
const g = globalThis as unknown as { __fakeNowMs?: number | null };

export const fakeNowAllowed = () => process.env.NODE_ENV !== "production";

export function getNow(): Date {
  if (fakeNowAllowed()) {
    if (typeof g.__fakeNowMs === "number") return new Date(g.__fakeNowMs);
    const env = process.env.APP_FAKE_NOW?.trim();
    if (env) {
      const t = Date.parse(env);
      if (!Number.isNaN(t)) return new Date(t);
    }
  }
  return new Date();
}

export function setFakeNow(ms: number | null) {
  if (!fakeNowAllowed()) return;
  g.__fakeNowMs = ms;
}
