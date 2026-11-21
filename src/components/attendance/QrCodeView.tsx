"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/** Renders a QR code as a crisp image. Always dark on white with a quiet zone, which every phone camera reads best. */
export function QrCodeView({ value, size = 320, className, label }: { value: string; size?: number; className?: string; label?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(value, { width: size * 2, margin: 2, errorCorrectionLevel: "M", color: { dark: "#073A4B", light: "#FFFFFF" } }).then((u) => live && setSrc(u));
    return () => { live = false; };
  }, [value, size]);
  return (
    <div className={cn("grid place-items-center rounded-3xl bg-white p-3 shadow-lift", className)} style={{ width: size, height: size, maxWidth: "100%" }} data-testid="qr-image">
      {src ? // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={label ?? "QR"} width={size} height={size} className="h-full w-full" /> : <div className="h-full w-full animate-pulse rounded-2xl bg-line/60" />}
    </div>
  );
}

export async function qrPng(value: string, width = 1200): Promise<string> {
  return QRCode.toDataURL(value, { width, margin: 3, errorCorrectionLevel: "M", color: { dark: "#073A4B", light: "#FFFFFF" } });
}
