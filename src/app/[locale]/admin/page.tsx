import { getTranslations, setRequestLocale } from "next-intl/server";
import { Mascot } from "@/components/brand/Mascot";
import { Floaty } from "@/components/ui/motion";
import { requireUser } from "@/lib/session";

export default async function AdminHome({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const t = await getTranslations("admin");
  return (
    <div className="relative overflow-hidden rounded-tile bg-gradient-to-br from-primary to-deep p-8 text-white shadow-lift sm:p-10">
      <div className="grid items-center gap-4 sm:grid-cols-[1fr_auto]">
        <div>
          <h1 className="text-4xl font-bold">{t("welcome", { name: user.fullName.split(" ")[0] ?? "" })}</h1>
          <p className="mt-2 max-w-md text-white/85">{t("text")}</p>
        </div>
        <Floaty className="hidden sm:block"><Mascot size={170} /></Floaty>
      </div>
    </div>
  );
}
