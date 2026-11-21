"use client";

import { Camera } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { UserAvatar } from "@/components/layout/UserAvatar";
import { ImageCropDialog } from "@/components/profile/ImageCropDialogLazy";
import { MAX_UPLOAD_BYTES } from "@/lib/images-shared";

/** Choose + crop a square photo. Holds the cropped blob until the parent uploads it. */
export function PhotoPicker({ name, currentUrl, blob, onBlob, label }: { name: string; currentUrl?: string | null; blob: Blob | null; onBlob: (b: Blob) => void; label: string }) {
  const te = useTranslations("profile.crop.errors");
  const input = useRef<HTMLInputElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  function pick(file?: File) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return void toast.error(te("badType"));
    if (file.size > MAX_UPLOAD_BYTES) return void toast.error(te("tooLarge"));
    setSrc(URL.createObjectURL(file));
  }
  return (
    <div className="flex items-center gap-4">
      <UserAvatar name={name || "?"} url={preview ?? currentUrl} size={72} />
      <button type="button" onClick={() => input.current?.click()} className="flex items-center gap-2 rounded-2xl bg-surface-2 px-4 py-2.5 font-display font-semibold ring-1 ring-line hover:bg-surface">
        <Camera className="h-4 w-4" />{label}
      </button>
      <input ref={input} type="file" hidden accept="image/jpeg,image/png,image/webp" data-testid="photo-input" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
      <ImageCropDialog src={src} kind="avatar" onCancel={() => setSrc(null)} onSave={async (b) => { onBlob(b); setPreview(URL.createObjectURL(b)); setSrc(null); }} />
      {blob && <span className="sr-only">photo selected</span>}
    </div>
  );
}

export async function uploadTeacherPhoto(teacherId: string, blob: Blob): Promise<boolean> {
  const fd = new FormData();
  fd.append("file", blob, "avatar.jpg");
  const res = await fetch(`/api/admin/teachers/${teacherId}/avatar`, { method: "POST", body: fd }).catch(() => null);
  return !!res?.ok;
}
