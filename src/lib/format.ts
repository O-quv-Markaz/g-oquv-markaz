/** 1200000 -> "1 200 000" */
export function formatUzs(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}
/** "1 200 000" or "1200000" -> 1200000 (NaN-safe: returns 0 for empty) */
export function parseUzs(s: string): number {
  const d = s.replace(/\D/g, "");
  return d ? Number(d) : 0;
}
