"use client";

import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";
import Cropper, { type Area } from "react-easy-crop";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";

async function cropToBlob(src: string, area: Area, outW: number, outH: number): Promise<Blob> {
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = src;
  });
  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, area.x, area.y, area.width, area.height, 0, 0, outW, outH);
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("blob"))), "image/jpeg", 0.92));
}

export function ImageCropDialog({
  src, kind, onCancel, onSave,
}: { src: string | null; kind: "avatar" | "cover"; onCancel: () => void; onSave: (blob: Blob) => Promise<void> }) {
  const t = useTranslations("profile.crop");
  const tc = useTranslations("common");
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [area, setArea] = useState<Area | null>(null);
  const [busy, setBusy] = useState(false);
  const avatar = kind === "avatar";
  const onComplete = useCallback((_: Area, px: Area) => setArea(px), []);

  async function apply() {
    if (!src || !area) return;
    setBusy(true);
    try {
      const blob = await cropToBlob(src, area, avatar ? 512 : 1600, avatar ? 512 : 600);
      await onSave(blob);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={!!src} onClose={() => !busy && onCancel()} title={avatar ? t("avatarTitle") : t("coverTitle")}>
      <div className="relative h-72 overflow-hidden rounded-3xl bg-deep sm:h-80">
        {src && (
          <Cropper image={src} crop={crop} zoom={zoom} aspect={avatar ? 1 : 8 / 3} cropShape={avatar ? "round" : "rect"} showGrid={!avatar}
            onCropChange={setCrop} onZoomChange={setZoom} onCropComplete={onComplete} />
        )}
      </div>
      <label className="mt-5 flex items-center gap-4 font-display font-semibold">
        {t("zoom")}
        <input type="range" min={1} max={3} step={0.02} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="h-2 flex-1 accent-[rgb(var(--primary))]" />
      </label>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" type="button" onClick={onCancel} disabled={busy}>{tc("cancel")}</Button>
        <Button type="button" onClick={apply} disabled={busy || !area}>
          {busy && <Loader2 className="h-5 w-5 animate-spin" />} {busy ? t("uploading") : t("apply")}
        </Button>
      </div>
    </Modal>
  );
}
