"use client";

import { useLocale } from "next-intl";
import { usePathname, useRouter } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { setPreferenceAction } from "@/app/actions/profile";
import { cn } from "@/lib/utils";

const NAMES: Record<string, string> = { uz: "Oʻzbekcha", ru: "Русский", en: "English" };

export function LocaleSwitcher() {
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  return (
    <div className="flex rounded-2xl bg-surface p-1 shadow-soft" role="group" aria-label="Language">
      {routing.locales.map((l) => (
        <button
          key={l}
          onClick={() => {
            document.cookie = `NEXT_LOCALE=${l}; path=/; max-age=31536000; samesite=lax`;
            void setPreferenceAction({ locale: l });
            router.replace(pathname, { locale: l });
          }}
          aria-pressed={l === locale}
          title={NAMES[l]}
          lang={l}
          aria-label={NAMES[l]}
          className={cn(
            "rounded-xl px-2.5 py-1.5 font-display text-sm font-semibold uppercase transition-colors",
            l === locale ? "bg-primary text-white shadow-clay" : "text-muted hover:text-ink",
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
