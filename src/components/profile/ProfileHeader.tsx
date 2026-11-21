"use client";

import { motion } from "framer-motion";
import { Camera, ImagePlus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { UserAvatar } from "@/components/layout/UserAvatar";
import { MAX_UPLOAD_BYTES } from "@/lib/images-shared";
import { ImageCropDialog } from "./ImageCropDialogLazy";

type Kind = "avatar" | "cover";

export function ProfileHeader({
  name, role, avatarUrl, coverUrl, onChange,
}: { name: string; role: string; avatarUrl: string | null; coverUrl: string | null; onChange: (k: Kind, url: string | null) => void }) {
  const t = useTranslations("profile");
  const te = useTranslations("profile.crop.errors");
  const tc = useTranslations("profile.crop");
  const avatarInput = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  const [crop, setCrop] = useState<{ kind: Kind; src: string } | null>(null);

  function pick(kind: Kind, file?: File) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return void toast.error(te("badType"));
    if (file.size > MAX_UPLOAD_BYTES) return void toast.error(te("tooLarge"));
    setCrop({ kind, src: URL.createObjectURL(file) });
  }

  async function upload(blob: Blob) {
    if (!crop) return;
    const { kind } = crop;
    const prev = kind === "avatar" ? avatarUrl : coverUrl;
    const preview = URL.createObjectURL(blob);
    onChange(kind, preview); // optimistic preview
    setCrop(null);
    const fd = new FormData();
    fd.append("file", blob, `${kind}.jpg`);
    try {
      const res = await fetch(`/api/profile/image/${kind}`, { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "generic");
      onChange(kind, data.url);
      toast.success(tc("done"));
    } catch (e) {
      onChange(kind, prev);
      const key = e instanceof Error ? e.message : "generic";
      toast.error(te((["badType", "tooLarge", "noFile", "unauthorized", "rateLimited"].includes(key) ? key : "generic") as never));
    }
  }

  async function remove(kind: Kind) {
    const prev = kind === "avatar" ? avatarUrl : coverUrl;
    onChange(kind, null);
    const res = await fetch(`/api/profile/image/${kind}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) { onChange(kind, prev); toast.error(te("generic")); } else toast.success(tc("removed"));
  }

  const btn = "flex items-center gap-2 rounded-2xl bg-surface/90 px-3.5 py-2 font-display text-sm font-semibold shadow-soft backdrop-blur transition-transform hover:-translate-y-0.5 active:translate-y-0.5";
  return (
    <div className="card overflow-hidden">
      <div className="relative h-40 sm:h-56">
        {coverUrl ? // eslint-disable-next-line @next/next/no-img-element
          <img src={coverUrl} alt="" className="h-full w-full object-cover" /> : <DefaultCover />}
        <div className="absolute right-3 top-3 flex flex-wrap justify-end gap-2">
          <button type="button" className={btn} onClick={() => coverInput.current?.click()}><ImagePlus className="h-4 w-4" />{t("changeCover")}</button>
          {coverUrl && <button type="button" className={btn} onClick={() => remove("cover")} aria-label={t("removeCover")}><Trash2 className="h-4 w-4" /></button>}
        </div>
      </div>
      <div className="relative flex flex-wrap items-end gap-4 px-5 pb-5 sm:px-8">
        <div className="relative -mt-16 sm:-mt-20">
          <div className="rounded-full bg-bg p-1.5 shadow-lift">
            <UserAvatar name={name} url={avatarUrl} size={128} className="sm:!h-36 sm:!w-36" />
          </div>
          <motion.button
            type="button" whileTap={{ scale: 0.9 }} onClick={() => avatarInput.current?.click()} aria-label={t("changeAvatar")}
            className="absolute bottom-1 right-1 grid h-11 w-11 place-items-center rounded-full bg-primary text-white shadow-clay"
          >
            <Camera className="h-5 w-5" />
          </motion.button>
        </div>
        <div className="min-w-0 flex-1 pt-3">
          <h1 className="truncate text-3xl font-bold">{name}</h1>
          <p className="font-display font-semibold text-primary">{role}</p>
        </div>
        {avatarUrl && (
          <button type="button" onClick={() => remove("avatar")} className="flex items-center gap-2 text-sm font-semibold text-muted hover:text-pink">
            <Trash2 className="h-4 w-4" /> {t("removePhoto")}
          </button>
        )}
      </div>
      <input ref={avatarInput} type="file" accept="image/jpeg,image/png,image/webp" hidden data-testid="avatar-input" onChange={(e) => { pick("avatar", e.target.files?.[0]); e.target.value = ""; }} />
      <input ref={coverInput} type="file" accept="image/jpeg,image/png,image/webp" hidden data-testid="cover-input" onChange={(e) => { pick("cover", e.target.files?.[0]); e.target.value = ""; }} />
      <ImageCropDialog src={crop?.src ?? null} kind={crop?.kind ?? "avatar"} onCancel={() => setCrop(null)} onSave={upload} />
    </div>
  );
}

/** Default animated gradient cover. */
function DefaultCover() {
  return (
    <div className="relative h-full w-full overflow-hidden bg-gradient-to-br from-primary via-[#1fb5c9] to-mint">
      <div className="blob absolute -left-10 -top-16 h-64 w-64 bg-white" />
      <div className="blob absolute -bottom-24 right-10 h-72 w-72 bg-white" style={{ animationDelay: "4s" }} />
      <div className="blob absolute left-1/2 top-6 h-32 w-32 bg-white" style={{ animationDelay: "8s" }} />
    </div>
  );
}
