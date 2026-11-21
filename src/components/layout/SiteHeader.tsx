import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Logo } from "@/components/brand/Logo";
import { LocaleSwitcher } from "./LocaleSwitcher";
import { ThemeToggle } from "./ThemeToggle";

export function SiteHeader() {
  const t = useTranslations();
  const links = [
    ["#skills", t("nav.skills")],
    ["#features", t("nav.features")],
    ["#roadmap", t("nav.roadmap")],
    ["#contact", t("nav.contact")],
  ] as const;
  return (
    <header className="sticky top-3 z-40 mx-auto mt-3 flex w-[min(1180px,calc(100%-1.5rem))] items-center justify-between gap-3 rounded-3xl px-4 py-2.5 shadow-soft glass">
      <Link href="/" aria-label="Home">
        <Logo />
      </Link>
      <nav className="hidden items-center gap-1 lg:flex">
        {links.map(([href, label]) => (
          <a key={href} href={href} className="rounded-xl px-3 py-2 font-display font-medium text-muted transition-colors hover:bg-surface hover:text-ink">
            {label}
          </a>
        ))}
      </nav>
      <div className="flex items-center gap-2">
        <LocaleSwitcher />
        <ThemeToggle />
        <Link
          href="/login"
          className="hidden rounded-2xl bg-primary px-5 py-2.5 font-display font-semibold text-white shadow-clay transition-transform hover:-translate-y-0.5 active:translate-y-0.5 sm:inline-block"
        >
          {t("common.login")}
        </Link>
      </div>
    </header>
  );
}
