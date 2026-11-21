import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Mascot } from "@/components/brand/Mascot";

export default function NotFound() {
  const t = useTranslations();
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div>
        <Mascot size={200} className="mx-auto animate-float" />
        <h1 className="mt-4 text-4xl font-bold">{t("notFound.title")}</h1>
        <p className="mt-2 text-muted">{t("notFound.text")}</p>
        <Link href="/" className="mt-6 inline-block rounded-2xl bg-primary px-6 py-3 font-display font-semibold text-white shadow-clay">
          {t("common.backHome")}
        </Link>
      </div>
    </main>
  );
}
