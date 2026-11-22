/** Tiny client-side bus: whoever receives an XP result from the server calls emitXp(); the shell shows the chip / level-up. */
export interface XpAwardDetail { awarded: number; level: number; leveledUp: boolean }
export const XP_EVENT = "xp:award";
export function emitXp(d: XpAwardDetail | null | undefined) {
  if (typeof window === "undefined" || !d || d.awarded <= 0) return;
  window.dispatchEvent(new CustomEvent<XpAwardDetail>(XP_EVENT, { detail: d }));
}
