/**
 * Pure billing rules (no database, no clock): dates are center-local "YYYY-MM-DD" strings (Asia/Tashkent has no DST,
 * so plain calendar arithmetic is exact), money is whole UZS. Everything takes `today` as a parameter.
 */
export type Ymd = string;
export type PaymentMethod = "CASH" | "CARD" | "BANK_TRANSFER" | "OTHER";
export const PAYMENT_METHODS: PaymentMethod[] = ["CASH", "CARD", "BANK_TRANSFER", "OTHER"];
export type InvoiceStatus = "PAID" | "PARTIAL" | "UNPAID" | "DUE_SOON" | "OVERDUE";

export interface BillingSettings { graceDays: number; dueSoonDays: number }
export const BILLING_DEFAULTS: BillingSettings = { graceDays: 3, dueSoonDays: 5 };

/** A period is never shorter than this, so changing the billing day cannot create a tiny period. */
export const MIN_PERIOD_DAYS = 20;

const DAY_MS = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");
const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isYmd(s: string): boolean {
  const m = YMD.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
  return d.getUTCFullYear() === +m[1]! && d.getUTCMonth() === +m[2]! - 1 && d.getUTCDate() === +m[3]!;
}
const toDays = (s: Ymd) => { const m = YMD.exec(s); if (!m) throw new Error(`Invalid date "${s}"`); return Math.round(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!) / DAY_MS); };
const fromDays = (n: number): Ymd => { const d = new Date(n * DAY_MS); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
export const addDays = (s: Ymd, n: number): Ymd => fromDays(toDays(s) + n);
/** b - a in whole days */
export const diffDays = (a: Ymd, b: Ymd): number => toDays(b) - toDays(a);
export const dayOfMonth = (s: Ymd): number => Number(s.slice(8, 10));

/** The day of the month invoices start on: the admin's choice, else the joining day (28 at most). */
export function effectiveBillingDay(billingDay: number | null | undefined, joined: Ymd): number {
  if (billingDay && billingDay >= 1 && billingDay <= 28) return billingDay;
  return Math.min(28, dayOfMonth(joined));
}

/** First date on or after `from` whose day of the month is `dom` (1..28, so it exists in every month). */
function firstWithDay(from: Ymd, dom: number): Ymd {
  const d = dayOfMonth(from);
  if (d === dom) return from;
  if (d < dom) return `${from.slice(0, 8)}${pad(dom)}`;
  const y = Number(from.slice(0, 4)), mo = Number(from.slice(5, 7));
  const ny = mo === 12 ? y + 1 : y, nm = mo === 12 ? 1 : mo + 1;
  return `${ny}-${pad(nm)}-${pad(dom)}`;
}

/** Last day of the period that starts on `start`: the day before the next billing day that is ≥ 20 days away. */
export function periodEndFor(start: Ymd, billingDay: number): Ymd {
  return addDays(firstWithDay(addDays(start, MIN_PERIOD_DAYS), billingDay), -1);
}

export interface PlannedPeriod { periodStart: Ymd; periodEnd: Ymd; dueDate: Ymd }

/**
 * The invoice periods that should exist for an enrollment and do not yet. Periods are contiguous: the first starts on the
 * joining day, each next one the day after the previous ends. `horizon` is the last period start to generate (today +
 * dueSoonDays, so an upcoming invoice exists in time to be "due soon"); `until` (the day the student left, or the group
 * ended) stops generation: no period starts after it.
 */
export function planPeriods(p: { joined: Ymd; billingDay: number | null | undefined; lastEnd?: Ymd | null; horizon: Ymd; until?: Ymd | null }): PlannedPeriod[] {
  const bd = effectiveBillingDay(p.billingDay, p.joined);
  const out: PlannedPeriod[] = [];
  let start = p.lastEnd ? addDays(p.lastEnd, 1) : p.joined;
  for (let i = 0; i < 600 && diffDays(start, p.horizon) >= 0 && (!p.until || diffDays(start, p.until) >= 0); i++) {
    const end = periodEndFor(start, bd);
    out.push({ periodStart: start, periodEnd: end, dueDate: start });
    start = addDays(end, 1);
  }
  return out;
}

export const feeFor = (groupFee: number, override: number | null | undefined) => (override ?? groupFee);

// ---------- allocation ----------
export interface AllocPayment { id: string; amount: number; paidAt: number; seq: number }
export interface AllocInvoice { id: string; amount: number; dueDate: Ymd; periodStart: Ymd }
export interface Allocation { paymentId: string; invoiceId: string; amount: number }

/**
 * Oldest unpaid invoice first, payments in the order they were made. Whatever no invoice can take is credit; it is
 * applied automatically when later invoices appear because the allocation is simply recomputed.
 */
export function allocatePayments(payments: AllocPayment[], invoices: AllocInvoice[]) {
  const inv = [...invoices].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.periodStart.localeCompare(b.periodStart) || a.id.localeCompare(b.id));
  const pay = [...payments].sort((a, b) => a.paidAt - b.paidAt || a.seq - b.seq || a.id.localeCompare(b.id));
  const room = new Map(inv.map((i) => [i.id, Math.max(0, i.amount)]));
  const paid = new Map(inv.map((i) => [i.id, 0]));
  const allocations: Allocation[] = [];
  let credit = 0;
  for (const p of pay) {
    let left = p.amount;
    for (const i of inv) {
      if (left <= 0) break;
      const r = room.get(i.id)!;
      if (r <= 0) continue;
      const take = Math.min(r, left);
      room.set(i.id, r - take); paid.set(i.id, paid.get(i.id)! + take); left -= take;
      allocations.push({ paymentId: p.id, invoiceId: i.id, amount: take });
    }
    credit += left;
  }
  return { allocations, paid, credit };
}

/** Where an amount would go: oldest outstanding invoice first, the rest is credit for invoices not generated yet. */
export function previewAllocation(invoices: { id: string; dueDate: Ymd; outstanding: number }[], amount: number) {
  let left = Math.max(0, amount);
  const parts: { invoiceId: string; amount: number; fully: boolean }[] = [];
  for (const i of [...invoices].filter((x) => x.outstanding > 0).sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id))) {
    if (left <= 0) break;
    const take = Math.min(i.outstanding, left);
    parts.push({ invoiceId: i.id, amount: take, fully: take === i.outstanding });
    left -= take;
  }
  return { parts, credit: left };
}

// ---------- statuses ----------
export type BaseStatus = "PAID" | "PARTIAL" | "UNPAID";
/** The time-independent status that is stored on the invoice. */
export const baseStatus = (amount: number, paid: number): BaseStatus => (amount - paid <= 0 ? "PAID" : paid > 0 ? "PARTIAL" : "UNPAID");

export interface InvoiceFacts { amount: number; paid: number; dueDate: Ymd }

/** PAID > OVERDUE > PARTIAL > DUE_SOON > UNPAID. Overdue = money still owed and today is past dueDate + graceDays. */
export function invoiceStatus(inv: InvoiceFacts, today: Ymd, s: BillingSettings = BILLING_DEFAULTS): InvoiceStatus {
  if (inv.amount - inv.paid <= 0) return "PAID";
  if (diffDays(addDays(inv.dueDate, s.graceDays), today) > 0) return "OVERDUE";
  if (inv.paid > 0) return "PARTIAL";
  const until = diffDays(today, inv.dueDate);
  if (until >= 0 && until <= s.dueSoonDays) return "DUE_SOON";
  return "UNPAID";
}
export const outstanding = (inv: Pick<InvoiceFacts, "amount" | "paid">) => Math.max(0, inv.amount - inv.paid);

// ---------- money ----------
const NNBSP = " "; // narrow no-break space between digit groups
const NBSP = " ";
export const CURRENCY: Record<string, string> = { en: "UZS", uz: "soʻm", ru: "сум" };

/** 450000 → "450 000 soʻm" (uz), "450 000 UZS" (en), "450 000 сум" (ru). Whole numbers only. */
export function formatMoney(n: number, locale: string = "en", withCurrency = true): string {
  const v = Math.round(n);
  const digits = String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, NNBSP);
  return `${v < 0 ? "−" : ""}${digits}${withCurrency ? NBSP + (CURRENCY[locale] ?? CURRENCY.en) : ""}`;
}

/** "450 000", "450,000", "450000 so'm" → 450000; anything else → null. */
export function parseMoney(input: string): number | null {
  if (/[.,]\d{1,2}(\D*)$/.test(input.trim())) return null; // "12.5" is a decimal, not a thousands group
  const cleaned = input.replace(/[\s  ,._']/g, "").replace(/(so.?m|uzs|сум)$/i, "");
  return /^\d{1,12}$/.test(cleaned) ? Number(cleaned) : null;
}
