import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { PageHeader } from "@/components/admin/common";
import { SectionTabs } from "@/components/attendance/SectionTabs";
import { LearningSettingsForm } from "@/components/learning/LearningSettingsForm";
import { DuelSettingsForm } from "@/components/learning/DuelSettingsForm";
import { duelSettings } from "@/lib/duel-db";
import { getUploadSettings } from "@/lib/learn-settings";
import { Link } from "@/i18n/navigation";
import { BillingSettingsForm } from "@/components/admin/BillingSettingsForm";
import { SettingsForm, SoonLists } from "@/components/attendance/SettingsForm";
import { getBillingSettings, getTeachersCanRecord } from "@/lib/billing-db";
import { getSettings } from "@/lib/settings";
import { requireUser } from "@/lib/session";
import { isSimulated } from "@/lib/telegram";

export default async function SettingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "settings:attendance", locale);
  requireCan(user, "settings:billing", locale);
  const [t, tc, tg] = await Promise.all([getTranslations("att"), getTranslations("ctr.links"), getTranslations("tg.links")]);
  const simulated = isSimulated() && process.env.NODE_ENV !== "production";
  const s = await getSettings();
  const billing = { ...(await getBillingSettings()), teachersCanRecordPayments: await getTeachersCanRecord() };
  const tabs = [{ key: "today", label: t("tabs.today"), href: "/admin/attendance" }, { key: "qr", label: t("tabs.qr"), href: "/admin/attendance/qr" }, { key: "settings", label: t("tabs.settings"), href: "/admin/settings" }];
  return (
    <>
      <PageHeader title={t("settings.title")} subtitle={t("settings.subtitle")} />
      <SectionTabs current="settings" items={tabs} />
      <nav className="mb-5 grid gap-3 sm:grid-cols-3" aria-label={tc("quick")} data-testid="settings-links">
        {([["center", "/admin/settings/center"], ["holidays", "/admin/settings/holidays"], ["audit", "/admin/audit"]] as const).map(([k, href]) => (
          <Link key={k} href={href} data-testid={`settings-link-${k}`} className="card block p-5 transition-shadow hover:shadow-lift"><p className="font-display text-lg font-semibold">{tc(`${k}.title`)}</p><p className="mt-1 text-sm text-muted">{tc(`${k}.text`)}</p></Link>
        ))}
      </nav>
      <nav className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label={tc("quick")} data-testid="settings-links-c1">
        {([["notifications", "/admin/settings/notifications"], ["messages", "/admin/settings/messages"], ["payments", "/admin/settings/payments"], ["users", "/admin/settings/users"], ...(simulated ? [["simulator", "/admin/settings/telegram-simulator"]] : [])] as const).map(([k, href]) => (
          <Link key={k} href={href} data-testid={`settings-link-${k}`} className="card block p-5 transition-shadow hover:shadow-lift"><p className="font-display text-lg font-semibold">{tg(`${k}.title`)}</p><p className="mt-1 text-sm text-muted">{tg(`${k}.text`)}</p></Link>
        ))}
      </nav>
      <div className="space-y-5">
        <h2 className="text-2xl font-bold">{t("settings.attendance")}</h2>
        <SettingsForm initial={{
          qrMode: s.qrMode, qrRotationSeconds: s.qrRotationSeconds, geofenceMode: s.geofenceMode, geofenceRadiusMeters: s.geofenceRadiusMeters, maxGpsAccuracyMeters: s.maxGpsAccuracyMeters,
          centerLat: s.centerLat === null ? "" : String(s.centerLat), centerLng: s.centerLng === null ? "" : String(s.centerLng),
          defaultCheckInOpensMinutesBefore: s.defaultWindows.checkInOpensMinutesBefore, defaultCheckInClosesMinutesAfter: s.defaultWindows.checkInClosesMinutesAfter,
          defaultCheckOutOpensMinutesBefore: s.defaultWindows.checkOutOpensMinutesBefore, defaultCheckOutClosesMinutesAfter: s.defaultWindows.checkOutClosesMinutesAfter,
          defaultCheckOutPolicy: s.defaultCheckOutPolicy,
        }} />
        <BillingSettingsForm initial={billing} />
        <LearningSettingsForm initial={await getUploadSettings()} />
        <DuelSettingsForm initial={await duelSettings()} />
        <SoonLists />
      </div>
    </>
  );
}
