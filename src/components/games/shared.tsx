"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";

/** Shows the translated reason of a failed games action. */
export function useGameToast() {
  const t = useTranslations("games");
  const tf = t as unknown as (key: string) => string;
  return (r: { ok: boolean; code?: string }) => {
    if (!r.ok) toast.error(tf(`err.${r.code ?? "invalid"}`));
    return r.ok;
  };
}

export const selectCls = "w-full rounded-2xl bg-surface-2 px-4 py-3 text-base ring-1 ring-line outline-none focus:ring-4 focus:ring-primary/30";
