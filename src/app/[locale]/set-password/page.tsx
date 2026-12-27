import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { AuthShell } from "@/components/auth/AuthShell";
import { SetPasswordForm } from "@/components/auth/SetPasswordForm";
import { homeForRole, type Role } from "@/lib/access";
import { requireUser } from "@/lib/session";

export default async function SetPasswordPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT", "TEACHER", "ADMIN", "PARENT"], { allowMustChange: true });
  if (!user.mustChangePassword) redirect({ href: homeForRole(user.role as Role), locale });
  const t = await getTranslations("setPassword");
  return (
    <AuthShell caption={t("side")} mood="thinking">
      <SetPasswordForm locale={locale} />
    </AuthShell>
  );
}
