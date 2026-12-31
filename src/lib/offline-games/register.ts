/** Registers the service worker and downloads the offline games page with its scripts, so the page can start without the internet. */
export async function registerOffline(locale: string): Promise<boolean> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return false;
  try {
    await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise<void>((ok) => { const t = setTimeout(ok, 3000); navigator.serviceWorker.addEventListener("controllerchange", () => { clearTimeout(t); ok(); }, { once: true }); });
    const url = `/${locale}/admin/games/offline`;
    const res = await fetch(url, { credentials: "same-origin" }); // the worker keeps this copy
    if (!res.ok || res.redirected) return false;
    const html = await res.text();
    const assets = [...new Set([...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)].map((m) => m[1]!))];
    await Promise.all(assets.map((a) => fetch(a).then((r) => r.arrayBuffer()).catch(() => null)));
    return true;
  } catch { return false; }
}
