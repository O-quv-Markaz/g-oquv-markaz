import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { PageHeader } from "@/components/admin/common";
import { SectionTabs } from "@/components/attendance/SectionTabs";
import { LearningSettingsForm } from "@/components/learning/LearningSettingsForm";
import { DuelSettingsForm } from "@/components/learning/DuelSettingsForm";
import { duelSettings } from "@/lib/duel-db";
import { getUploadSettings } from "@/lib/learn-settings";
import { BillingSettingsForm } from "@/components/admin/BillingSettingsForm";
import { SettingsForm, SoonLists } from "@/components/attendance/SettingsForm";
import { getBillingSettings, getTeachersCanRecord } from "@/lib/billing-db";
import { getSettings } from "@/lib/settings";
import { requireUser } from "@/lib/session";

export default async function SettingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "settings:attendance", locale);
  requireCan(user, "settings:billing", locale);
  const t = await getTranslations("att");
  const s = await getSettings();
  const billing = { ...(await getBillingSettings()), teachersCanRecordPayments: await getTeachersCanRecord() };
  const tabs = [{ key: "today", label: t("tabs.today"), href: "/admin/attendance" }, { key: "qr", label: t("tabs.qr"), href: "/admin/attendance/qr" }, { key: "settings", label: t("tabs.settings"), href: "/admin/settings" }];
  return (
    <>
      <PageHeader title={t("settings.title")} subtitle={t("settings.subtitle")} />
      <SectionTabs current="settings" items={tabs} />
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
