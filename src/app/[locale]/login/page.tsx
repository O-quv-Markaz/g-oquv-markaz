import { setRequestLocale, getTranslations } from "next-intl/server";
import { AuthShell } from "@/components/auth/AuthShell";
import { LoginForm } from "@/components/auth/LoginForm";
import { safeCallback } from "@/lib/access";

export default async function LoginPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ callbackUrl?: string }> }) {
  const { locale } = await params;
  const { callbackUrl } = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations("auth");
  return (
    <AuthShell caption={t("side")}>
      <LoginForm locale={locale} callbackUrl={safeCallback(callbackUrl) ?? undefined} />
    </AuthShell>
  );
}
