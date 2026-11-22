import { getTranslations } from "next-intl/server";
import { Section } from "@/components/admin/common";
import { Link } from "@/i18n/navigation";
import { guardianStatus, ownStatus } from "@/lib/telegram-link";
import type { CurrentUser } from "@/lib/session";
import { LinkPanel } from "./LinkPanel";

/** Telegram on a profile: the person's own link (verify phone) and, for a student, the parent link. `studentId` alone = the staff view of a student (guardian only). */
export async function TelegramSection({ user, studentId, self = true, prefsHref }: { user: Pick<CurrentUser, "id" | "role">; studentId?: string; self?: boolean; prefsHref?: string }) {
  const t = await getTranslations("tg.profile");
  const [own, guardian] = await Promise.all([self ? ownStatus(user.id) : null, studentId ? guardianStatus(user, studentId) : null]);
  return (
    <Section title={t("title")}>
      <div className="space-y-5">
        {own && <div><h3 className="mb-1 font-display font-semibold">{t("own")}</h3><LinkPanel mode="self" verified={own.verified} linked={own.linked} /></div>}
        {guardian && studentId && <div><h3 className="mb-1 font-display font-semibold">{t("parent")}</h3><LinkPanel mode="guardian" studentId={studentId} linkedCount={guardian.linked} hasGuardianPhone={!!guardian.guardianPhone} /></div>}
        {prefsHref && <Link href={prefsHref as never} className="inline-block font-semibold text-primary underline" data-testid="prefs-link">{t("prefs")}</Link>}
      </div>
    </Section>
  );
}
