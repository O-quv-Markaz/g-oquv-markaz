"use client";

import { useEffect, useState } from "react";

/**
 * A ticking clock that follows the SERVER time: the offset between the server's `now` and the browser clock is
 * measured once, so a wrong phone clock never changes what the student sees. (Statuses are still decided by the
 * server when something is recorded.)
 */
export function useServerNow(serverNowIso: string, tickMs = 1000): Date {
  const [now, setNow] = useState(() => new Date(serverNowIso));
  useEffect(() => {
    const offset = new Date(serverNowIso).getTime() - Date.now();
    const tick = () => setNow(new Date(Date.now() + offset));
    tick();
    const id = setInterval(tick, tickMs);
    return () => clearInterval(id);
  }, [serverNowIso, tickMs]);
  return now;
}
