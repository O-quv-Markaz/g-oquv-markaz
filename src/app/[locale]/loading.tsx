import { useTranslations } from "next-intl";

/** Whole-page loading state (login, onboarding and any segment without its own skeleton). Pure CSS, theme colours only. */
export default function Loading() {
  const t = useTranslations("common");
  return (
    <div role="status" aria-busy="true" aria-live="polite" className="grid min-h-[60vh] place-items-center p-6" data-testid="page-loading">
      <div className="flex flex-col items-center gap-5">
        <div className="relative h-16 w-16">
          <span aria-hidden className="absolute inset-0 rounded-full border-4 border-primary/20" />
          <span aria-hidden className="absolute inset-0 animate-spin rounded-full border-4 border-transparent border-t-primary motion-reduce:animate-none" />
          <span aria-hidden className="absolute inset-[22px] animate-pulse rounded-full bg-sun motion-reduce:animate-none" />
        </div>
        <p className="font-display text-base font-semibold text-muted">{t("loading")}…</p>
      </div>
    </div>
  );
}
