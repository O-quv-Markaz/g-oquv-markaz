/** Uzbek phone helpers. Canonical form: "+998XXXXXXXXX" (12 digits after +). */

/** Returns the canonical number or null if the input is not a valid Uzbek number. */
export function normalizeUzPhone(input: string): string | null {
  const digits = input.replace(/\D/g, "");
  let national: string;
  if (digits.length === 12 && digits.startsWith("998")) national = digits.slice(3);
  else if (digits.length === 9) national = digits;
  else if (digits.length === 10 && digits.startsWith("0")) national = digits.slice(1);
  else return null;
  // operator/area code is two digits and never starts with 0, 1 or 2
  if (!/^[3-9]\d{8}$/.test(national)) return null;
  return `+998${national}`;
}

/**
 * Formats user typing as "+998 XX XXX XX XX" for the input mask.
 * Robust to pasting a full number into the pre-filled "+998 " prefix (digits then start with 998998...).
 */
export function formatUzPhone(input: string): string {
  let d = input.replace(/\D/g, "");
  if (d.startsWith("998")) d = d.slice(3);
  // a national number has at most 9 digits, so a longer run that still starts with 998 carries a second country code
  while (d.length > 9 && d.startsWith("998")) d = d.slice(3);
  d = d.slice(0, 9);
  const parts = [d.slice(0, 2), d.slice(2, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean);
  return parts.length ? `+998 ${parts.join(" ")}` : input.trim() ? "+998 " : "";
}
