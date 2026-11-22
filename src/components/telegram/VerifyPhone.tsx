"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { Link, useRouter } from "@/i18n/navigation";
import { LinkPanel } from "./LinkPanel";

export function VerifyPhone({ next, required, devHelper, available }: { next: string; required: boolean; devHelper: boolean; available: boolean }) {
  const t = useTranslations("tg.verify"); const router = useRouter();
  return (
    <div className="space-y-5" data-testid="verify-phone">
      <div><h1 className="text-3xl font-bold">{t("title")}</h1><p className="mt-1 text-muted">{t("subtitle")}</p></div>
      {available ? <LinkPanel mode="self" verified={false} linked={false} devHelper={devHelper} onLinked={() => setTimeout(() => router.push(next as never), 1200)} /> : <p className="rounded-2xl bg-sun/25 p-4 text-sm text-[#8a6100]" data-testid="verify-nobot">{t("noBot")}</p>}
      {(!required || !available) && <Link href={next as never} data-testid="verify-skip"><Button type="button" variant="ghost" className="w-full">{t("skip")}</Button></Link>}
    </div>
  );
}
