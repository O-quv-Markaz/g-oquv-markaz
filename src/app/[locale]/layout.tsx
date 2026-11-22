import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import "@fontsource-variable/rubik/wght.css";
import "@fontsource-variable/nunito/wght.css";
import "../globals.css";
import { GridCursorBackground } from "@/components/effects/GridCursorBackground";
import { HoverGrow } from "@/components/effects/HoverGrow";
import { BrandProvider } from "@/components/brand/BrandProvider";
import { getCenterProfile } from "@/lib/center-profile";
import { Providers } from "@/components/layout/Providers";
import { routing } from "@/i18n/routing";

/** The center name, logo and contacts are editable in the database, so no page is prerendered at build time. */
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return { title: t("title"), description: t("description") };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!routing.locales.includes(locale as never)) notFound();
  setRequestLocale(locale);
  const [messages, center] = await Promise.all([getMessages(), getCenterProfile()]);
  return (
    <html lang={locale} suppressHydrationWarning>
      <body>
        <NextIntlClientProvider messages={messages}>
          <BrandProvider center={center}>
          <Providers>
            <GridCursorBackground />
            <HoverGrow />
            {children}
          </Providers>
          </BrandProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
