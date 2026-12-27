import { getTranslations, setRequestLocale } from "next-intl/server";
import { headers } from "next/headers";
import { requireCan } from "@/components/admin/guard";
import { PageHeader } from "@/components/admin/common";
import { Poster } from "@/components/attendance/Poster";
import { QrPanel } from "@/components/attendance/QrPanel";
import { SectionTabs } from "@/components/attendance/SectionTabs";
import { getCenterProfile } from "@/lib/center-profile";
import { createToken } from "@/lib/qr";
import { getNow } from "@/lib/now";
import { getSettings } from "@/lib/settings";
import { routing } from "@/i18n/routing";
import { requireUser } from "@/lib/session";

export default async function QrPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "qr:view", locale);
  const t = await getTranslations("att");
  const [s, center] = await Promise.all([getSettings(), getCenterProfile()]);
  // the poster carries the three languages regardless of the page language
  const langs = await Promise.all((["uz", "ru", "en"] as const).map(async (code) => {
    const tq = await getTranslations({ locale: code, namespace: "att.qr" });
    return { code, title: tq("posterTitle"), steps: tq.raw("posterSteps") as string[], foot: tq("posterFoot") };
  }));
  const h = await headers();
  const origin = process.env.APP_URL?.trim() || `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost:3000"}`;
  const url = `${origin.replace(/\/+$/, "")}/${routing.defaultLocale}/attend?k=${createToken({ mode: s.qrMode, version: s.centerQrVersion, rotationSeconds: s.qrRotationSeconds }, getNow().getTime())}`;
  const tabs = [{ key: "today", label: t("tabs.today"), href: "/admin/attendance" }, { key: "qr", label: t("tabs.qr"), href: "/admin/attendance/qr" }, ...(user.role === "ADMIN" ? [{ key: "settings", label: t("tabs.settings"), href: "/admin/settings" }] : [])];
  return (
    <>
      <PageHeader title={t("qr.title")} subtitle={t("qr.subtitle")} />
      <SectionTabs current="qr" items={tabs} />
      <QrPanel isAdmin={user.role === "ADMIN"} poster={<Poster brand={center.name} tagline={center.tagline} logoUrl={center.logoUrl} url={url} langs={langs} />} />
    </>
  );
}
