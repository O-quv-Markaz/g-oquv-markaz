import { Clock, KeyRound, MapPin, Phone, Send } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthShell } from "@/components/auth/AuthShell";
import { Link } from "@/i18n/navigation";
import { getCenterProfile } from "@/lib/center-profile";

/** Open sign-up is closed: accounts are created by the center. This page explains it and shows how to reach the center. */
export default async function RegisterPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const [t, center] = await Promise.all([getTranslations("auth"), getCenterProfile()]);
  const loc = locale === "ru" || locale === "en" ? locale : "uz";
  const tg = center.telegram.trim();
  const tgHref = tg ? (/^https?:\/\//.test(tg) ? tg : `https://t.me/${tg.replace(/^@/, "")}`) : "";
  return (
    <AuthShell caption={t("side")} mood="happy">
      <div className="card space-y-5 p-6 sm:p-8" data-testid="register-closed">
        <span className="grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary"><KeyRound className="h-7 w-7" aria-hidden /></span>
        <div>
          <h1 className="text-3xl font-bold">{t("closed.title")}</h1>
          <p className="mt-2 text-muted">{t("closed.text", { brand: center.name })}</p>
          <p className="mt-2 text-muted">{t("closed.help")}</p>
        </div>
        <ul className="space-y-2 text-sm" data-testid="register-contacts">
          {center.phones.map((p) => <li key={p} className="flex items-center gap-2"><Phone className="h-4 w-4 text-primary" aria-hidden /><a href={`tel:${p.replace(/[^\d+]/g, "")}`} className="font-semibold hover:underline">{p}</a></li>)}
          {tgHref && <li className="flex items-center gap-2"><Send className="h-4 w-4 text-primary" aria-hidden /><a href={tgHref} target="_blank" rel="noopener noreferrer" className="font-semibold hover:underline">{tg}</a></li>}
          {center.address[loc] && <li className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden /><span>{center.address[loc]}</span></li>}
          {center.workingHours && <li className="flex items-start gap-2"><Clock className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden /><span>{center.workingHours}</span></li>}
        </ul>
        <Link href="/login" className="inline-flex w-full items-center justify-center rounded-2xl bg-primary px-6 py-3 font-display font-semibold text-white shadow-clay" data-testid="register-to-login">{t("closed.login")}</Link>
      </div>
    </AuthShell>
  );
}
