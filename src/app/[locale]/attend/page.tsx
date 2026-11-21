import { getTranslations, setRequestLocale } from "next-intl/server";
import { Mascot } from "@/components/brand/Mascot";
import { AttendFlow } from "@/components/attendance/AttendFlow";
import { Button } from "@/components/ui/Button";
import { Link, redirect } from "@/i18n/navigation";
import { getCurrentUser } from "@/lib/session";
import { hasCenter } from "@/lib/geo";
import { getSettings } from "@/lib/settings";

/** The link inside the center QR. Login is enforced by the middleware (and comes back here afterwards). */
export default async function AttendPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ k?: string }> }) {
  const { locale } = await params;
  const { k } = await searchParams;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) redirect({ href: `/login?callbackUrl=${encodeURIComponent(`/attend${k ? `?k=${k}` : ""}`)}`, locale });
  const t = await getTranslations("att.attend");

  if (user!.role !== "STUDENT") {
    return (
      <main className="grid min-h-dvh place-items-center p-6 text-center" data-testid="for-students">
        <div className="card max-w-md p-8">
          <Mascot size={150} mood="thinking" className="mx-auto" />
          <h1 className="mt-3 text-3xl font-bold">{t("forStudents")}</h1>
          <p className="mt-2 text-muted">{t("forStudentsText")}</p>
          <Link href="/admin/attendance/qr" className="mt-6 inline-block"><Button type="button">{t("openQr")}</Button></Link>
        </div>
      </main>
    );
  }
  // keep the student's own language: the QR link carries the center's default locale
  if (user!.preferredLocale && user!.preferredLocale !== locale) redirect({ href: `/attend${k ? `?k=${encodeURIComponent(k)}` : ""}`, locale: user!.preferredLocale });

  const s = await getSettings();
  return <AttendFlow token={k ?? null} geofenceMode={s.geofenceMode} centerConfigured={hasCenter(s)} windows={{ open: s.defaultWindows.checkInOpensMinutesBefore, close: s.defaultWindows.checkInClosesMinutesAfter }} />;
}
