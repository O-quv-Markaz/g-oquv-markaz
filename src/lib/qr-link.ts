import { routing } from "@/i18n/routing";

/** The link inside the QR. APP_URL (e.g. https://ziyora.uz) wins; otherwise the origin the staff page was opened on. */
export function qrLink(req: Request, token: string): string {
  const base = (process.env.APP_URL?.trim() || new URL(req.url).origin).replace(/\/+$/, "");
  return `${base}/${routing.defaultLocale}/attend?k=${encodeURIComponent(token)}`;
}
