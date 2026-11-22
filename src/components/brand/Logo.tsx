"use client";

/* eslint-disable @next/next/no-img-element -- the logo is our own already-resized WebP */
import { cn } from "@/lib/utils";
import { useBrand } from "./BrandProvider";

/** Center logo + name. Without an uploaded logo it keeps the generated first-letter mark. */
export function Logo({ className }: { className?: string }) {
  const b = useBrand();
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)} data-testid="brand-logo">
      {b.logoUrl ? (
        <img src={b.logoUrl} alt="" width={40} height={40} className="h-10 w-10 rounded-2xl bg-white object-contain p-0.5 shadow-clay" data-testid="brand-logo-img" />
      ) : (
        <span className="grid h-10 w-10 place-items-center rounded-2xl bg-gradient-to-br from-[#2fb0d6] to-deep font-display text-xl font-bold text-sun shadow-clay">{b.name.charAt(0)}</span>
      )}
      <span className="font-display text-xl font-bold tracking-tight" data-testid="brand-name">{b.name}</span>
    </span>
  );
}
