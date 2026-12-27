import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { EmptyState, PageHeader, Section } from "@/components/admin/common";
import { ImportWizard } from "@/components/admin/ImportWizard";
import { Link } from "@/i18n/navigation";
import { listBatches } from "@/lib/import-db";
import { requireUser } from "@/lib/session";
import { formatDateTime } from "@/lib/homework-core";

/** Excel / CSV import of students (admin only). */
export default async function ImportPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "import:students", locale);
  const [t, batches] = await Promise.all([getTranslations("imp"), listBatches(user)]);
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <ImportWizard />
      <Section title={t("history.title")}>
        {!batches || batches.length === 0 ? <EmptyState compact title={t("history.empty")} /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-sm" data-testid="imp-history">
              <thead><tr>{(["date", "file", "by", "total", "created", "skipped", "parents"] as const).map((h) => <th key={h} className="px-3 py-2 font-display font-semibold">{t(`history.col.${h}` as never)}</th>)}</tr></thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.id} className="border-t border-line/70" data-testid={`imp-batch-${b.id}`}>
                    <td className="whitespace-nowrap px-3 py-2"><Link href={`/admin/import/${b.id}` as never} className="font-semibold text-primary hover:underline">{formatDateTime(locale, b.createdAt)}</Link></td>
                    <td className="max-w-48 truncate px-3 py-2">{b.fileName}</td>
                    <td className="px-3 py-2">{b.by ?? "—"}</td>
                    <td className="px-3 py-2">{b.totalRows}</td>
                    <td className="px-3 py-2 font-semibold text-[#058a68] dark:text-mint">{b.created}</td>
                    <td className="px-3 py-2">{b.skipped}</td>
                    <td className="px-3 py-2">{b.parentsCreated + b.parentsLinked}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  );
}
