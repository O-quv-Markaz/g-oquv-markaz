export interface CapacityState {
  active: number;
  capacity: number;
  free: number;
  full: boolean;
  over: boolean;
  pct: number; // 0..100 for the bar
}

export function capacityState(active: number, capacity: number): CapacityState {
  const cap = Math.max(0, capacity);
  return {
    active, capacity: cap,
    free: Math.max(0, cap - active),
    full: active >= cap,
    over: active > cap,
    pct: cap === 0 ? 100 : Math.min(100, Math.round((active / cap) * 100)),
  };
}

/** Whether `adding` more students fit. Going over is allowed only after the user confirms the warning. */
export function checkEnroll(active: number, capacity: number, adding: number, confirmed = false) {
  const overBy = Math.max(0, active + adding - capacity);
  return { ok: overBy === 0 || confirmed, overBy, needsConfirm: overBy > 0 && !confirmed };
}
