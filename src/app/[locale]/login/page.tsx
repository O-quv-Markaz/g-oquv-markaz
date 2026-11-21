import { Lock, User } from "lucide-react";
import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";
import { Logo } from "@/components/brand/Logo";
import { Mascot } from "@/components/brand/Mascot";
import { LocaleSwitcher } from "@/components/layout/LocaleSwitcher";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { Button } from "@/components/ui/Button";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { Blob, Floaty, Item, Stagger } from "@/components/ui/motion";
import { Link } from "@/i18n/navigation";

export default function LoginPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const t = useTranslations();
  return (
    <main className="grid min-h-dvh lg:grid-cols-2">
      <section className="relative flex flex-col px-6 py-6 sm:px-12">
        <div className="flex items-center justify-between">
          <Link href="/"><Logo /></Link>
          <div className="flex gap-2"><LocaleSwitcher /><ThemeToggle /></div>
        </div>
        <Stagger className="m-auto w-full max-w-md py-10">
          <Item><h1 className="text-4xl font-bold">{t("login.title")}</h1></Item>
          <Item><p className="mt-2 text-muted">{t("login.subtitle")}</p></Item>
          <Item>
            <form className="mt-8 space-y-4" aria-describedby="login-notice">
              {[
                ["email", User, "text", "login.email"],
                ["password", Lock, "password", "login.password"],
              ].map(([id, Icon, type, label]) => {
                const I = Icon as typeof User;
                return (
                  <label key={id as string} className="block">
                    <span className="mb-1.5 block font-display font-semibold">{t(label as string)}</span>
                    <span className="flex items-center gap-3 rounded-2xl bg-surface px-4 py-3.5 shadow-soft focus-within:ring-4 focus-within:ring-primary/30">
                      <I className="h-5 w-5 text-muted" aria-hidden />
                      <input disabled type={type as string} name={id as string} className="w-full bg-transparent outline-none disabled:cursor-not-allowed" />
                    </span>
                  </label>
                );
              })}
              <Button type="button" disabled className="mt-2 w-full">{t("login.submit")}</Button>
            </form>
          </Item>
          <Item>
            <p id="login-notice" className="mt-5 flex items-start gap-2 text-sm text-muted">
              <ComingSoon className="mt-0.5" /> {t("login.notice")}
            </p>
          </Item>
          <Item>
            <Link href="/dashboard" className="mt-6 inline-block font-display font-semibold text-primary underline-offset-4 hover:underline">
              {t("common.openDashboard")}
            </Link>
          </Item>
        </Stagger>
      </section>

      <aside className="relative hidden overflow-hidden bg-gradient-to-b from-[#7fd3ee] via-[#bfe9f6] to-[#e6f7fc] dark:from-deep dark:via-[#0a4a60] dark:to-[#0b6a86] lg:grid lg:place-items-center">
        <Blob className="-left-10 top-10 h-64 w-64" color="#fff" />
        <Blob className="-right-16 bottom-20 h-80 w-80" color="rgb(var(--sun))" delay={4} />
        <div className="text-center">
          <Floaty><Mascot size={320} /></Floaty>
          <p className="mt-6 font-display text-3xl font-semibold text-deep dark:text-white">{t("login.side")}</p>
        </div>
      </aside>
    </main>
  );
}
