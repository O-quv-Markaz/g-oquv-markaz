/* eslint-disable @next/next/no-img-element -- the logo is our own already-resized WebP */
import type { CenterProfile } from "@/lib/center-core";

/** Center logo, name and contacts at the top of every printed page (reports, receipts). */
export function PrintHeader({ center, locale, title, sub }: { center: CenterProfile; locale: "en" | "uz" | "ru"; title?: string; sub?: string }) {
  return (
    <header className="flex items-center gap-4 border-b-2 border-black/80 pb-3" data-testid="print-header">
      {center.logoUrl && <img src={center.logoUrl} alt="" className="h-14 w-14 object-contain" data-testid="print-logo" />}
      <div className="min-w-0 flex-1"><p className="text-xl font-bold leading-tight" data-testid="print-center-name">{center.name}</p>
        <p className="text-xs">{center.address[locale]}{center.phones[0] ? ` · ${center.phones[0]}` : ""}</p></div>
      {title && <div className="text-right"><p className="text-lg font-bold">{title}</p>{sub && <p className="text-xs">{sub}</p>}</div>}
    </header>
  );
}
