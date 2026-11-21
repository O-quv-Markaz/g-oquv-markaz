import { getTranslations, setRequestLocale } from "next-intl/server";
import { Mascot } from "@/components/brand/Mascot";
import { auth } from "@/lib/auth";
import { homeForRole } from "@/lib/access";
import { Link } from "@/i18n/navigation";

export default async function Forbidden({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("forbidden");
  const role = (await auth())?.user?.role;
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div>
        <Mascot size={200} mood="thinking" className="mx-auto" />
        <p className="mt-4 font-display text-6xl font-bold text-primary">403</p>
        <h1 className="mt-1 text-3xl font-bold">{t("title")}</h1>
        <p className="mx-auto mt-2 max-w-md text-muted">{t("text")}</p>
        <Link href={role ? homeForRole(role) : "/login"} className="mt-6 inline-block rounded-2xl bg-primary px-6 py-3 font-display font-semibold text-white shadow-clay">
          {t("action")}
        </Link>
      </div>
    </main>
  );
}
