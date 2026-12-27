import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { PageHeader, Section } from "@/components/admin/common";
import { Link } from "@/i18n/navigation";
import { formatDateTime } from "@/lib/homework-core";
import { getBatch } from "@/lib/import-db";
import { formatUzPhone } from "@/lib/phone";
import { requireUser } from "@/lib/session";

/** One import: the counts and what happened to every row (no passwords are kept anywhere). */
export default async function ImportBatchPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "import:students", locale);
  const [t, tr, b] = await Promise.all([getTranslations("imp"), getTranslations("imp.reason"), getBatch(user, id)]);
  if (!b) notFound();
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader back={<Link href="/admin/import" className="mb-2 inline-block text-sm font-semibold text-primary hover:underline">← {t("history.back")}</Link>} title={b.fileName} subtitle={`${formatDateTime(locale, b.createdAt)} · ${b.by ?? "—"}`} />
      <Section>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="imp-batch-summary">
          {([["total", b.totalRows], ["created", b.created], ["skipped", b.skipped], ["parents", b.parentsCreated + b.parentsLinked]] as const).map(([k, n]) => (
            <div key={k} className="rounded-2xl bg-surface-2 p-3 text-center"><dd className="font-display text-3xl font-bold">{n}</dd><dt className="text-sm text-muted">{t(`history.col.${k}` as never)}</dt></div>
          ))}
        </dl>
      </Section>
      <Section>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <thead><tr>{(["row", "status", "name", "phone", "reason"] as const).map((h) => <th key={h} className="px-3 py-2 font-display font-semibold">{t(`preview.col.${h}` as never)}</th>)}</tr></thead>
            <tbody>
              {b.rows.map((r) => (
                <tr key={r.id} className="border-t border-line/70">
                  <td className="px-3 py-2 text-muted">{r.rowNo}</td>
                  <td className="px-3 py-2">{t(`history.st.${r.status}` as never)}</td>
                  <td className="px-3 py-2 font-semibold">{r.studentId ? <Link href={`/admin/students/${r.studentId}` as never} className="text-primary hover:underline">{r.name}</Link> : r.name || "—"}</td>
                  <td className="whitespace-nowrap px-3 py-2">{r.phone ? formatUzPhone(r.phone) : "—"}</td>
                  <td className="px-3 py-2">{[r.code, ...r.warnings.split(",")].filter(Boolean).map((c) => tr(c as never)).join("; ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}
