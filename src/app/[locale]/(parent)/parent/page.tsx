import { ChevronRight, Users } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { EmptyState, PageHeader } from "@/components/admin/common";
import { UserAvatar } from "@/components/layout/UserAvatar";
import { Link, redirect } from "@/i18n/navigation";
import { childrenOf } from "@/lib/parent-db";
import { requireUser } from "@/lib/session";

/** The parent's home: their children (one child opens straight away). */
export default async function ParentHome({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["PARENT"]);
  const [t, kids] = await Promise.all([getTranslations("par.home"), childrenOf(user)]);
  if (kids.length === 1) redirect({ href: `/parent/${kids[0]!.id}` as never, locale });
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      {kids.length === 0 ? <EmptyState title={t("empty")} text={t("emptyText")} mood="happy" /> : (
        <ul className="grid gap-3" data-testid="children-list">
          {kids.map((c) => (
            <li key={c.id}>
              <Link href={`/parent/${c.id}` as never} data-testid={`child-card-${c.id}`} className="card flex items-center gap-4 p-4 transition-shadow hover:shadow-md sm:p-5">
                <UserAvatar name={c.fullName} url={c.avatarUrl} size={52} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-display text-lg font-semibold">{c.fullName}</p>
                  <p className="text-sm text-muted">{t(`relation.${c.relation}` as never)}</p>
                  <p className="mt-1 flex items-center gap-1.5 text-sm"><Users className="h-4 w-4 shrink-0 text-primary" /><span className="truncate">{c.groups.length ? c.groups.map((g) => g.name).join(", ") : t("noGroup")}</span></p>
                </div>
                <ChevronRight className="h-5 w-5 shrink-0 text-muted" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
