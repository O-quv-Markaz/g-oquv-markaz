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

