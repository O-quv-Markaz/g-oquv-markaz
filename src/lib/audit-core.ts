/** Audit metadata: redaction of anything sensitive and a readable flat form. Pure. */
const SENSITIVE = /pass(word)?|hash|secret|token|credential|temp(orary)?pw|otp|api[-_]?key|authorization|cookie/i;
export const REDACTED = "[redacted]";

/** Recursively replaces the value of any sensitive-looking key (and any bcrypt-looking string) and shortens very long strings. */
export function redactMetadata(value: unknown, depth = 0): unknown {
  if (depth > 6) return "…";
  if (Array.isArray(value)) return value.slice(0, 100).map((v) => redactMetadata(v, depth + 1));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SENSITIVE.test(k) ? REDACTED : redactMetadata(v, depth + 1)]));
  if (typeof value === "string") return /^\$2[aby]\$\d{2}\$/.test(value) ? REDACTED : value.length > 500 ? `${value.slice(0, 500)}…` : value;
  return value;
}
export function parseMetadata(raw: string): unknown { try { return redactMetadata(JSON.parse(raw)); } catch { return {}; } }
/** "key=value; key2=value2" for a table cell or a CSV column. */
export function flattenMetadata(meta: unknown, prefix = ""): string {
  if (meta === null || meta === undefined) return "";
  if (typeof meta !== "object") return String(meta);
  return Object.entries(meta as Record<string, unknown>).filter(([, v]) => v !== undefined).map(([k, v]) => (v && typeof v === "object" && !Array.isArray(v) ? flattenMetadata(v, `${prefix}${k}.`) : `${prefix}${k}=${Array.isArray(v) ? v.join(",") : String(v)}`)).join("; ");
}
