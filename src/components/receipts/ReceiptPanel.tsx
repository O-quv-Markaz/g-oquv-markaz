import { getTranslations } from "next-intl/server";
import { Section } from "@/components/admin/common";
import { ReceiptList } from "@/components/receipts/ReceiptList";
import { ReceiptSubmit } from "@/components/receipts/ReceiptSubmit";
import { getNow } from "@/lib/now";
import { monthOptions } from "@/lib/receipt-core";
import { receiptsOfStudent } from "@/lib/receipt-db";
import { localDateKey } from "@/lib/schedule";
import { db } from "@/lib/db";

/** "Send a receipt" + "My receipts" for one student. The caller already knows the viewer may act for these students; the loaders check again. */
export async function ReceiptPanel({ viewer, students, locale }: { viewer: { id: string; role: string }; students: { id: string; name: string }[]; locale: string }) {
  const t = await getTranslations("rcp");
  const today = localDateKey(getNow());
  const lists = await Promise.all(students.map(async (s) => ({ s, rows: (await receiptsOfStudent(viewer, s.id)) ?? [] })));
  const e = await db.enrollment.findFirst({ where: { studentId: students[0]?.id ?? "", status: "ACTIVE" }, select: { monthlyFeeOverride: true, group: { select: { monthlyFee: true } } }, orderBy: { joinedAt: "desc" } });
  return (
    <div className="space-y-5" data-testid="rcp-panel">
      <ReceiptSubmit students={students} months={monthOptions(today)} today={today} defaultMonth={today.slice(0, 7)} defaultAmount={e ? (e.monthlyFeeOverride ?? e.group.monthlyFee) : 0} />
      <Section title={t("list.title")}>
        {lists.map(({ s, rows }) => (
          <div key={s.id} className="space-y-1">
            {students.length > 1 && <h3 className="font-display font-semibold">{s.name}</h3>}
            <ReceiptList rows={rows} locale={locale} />
          </div>
        ))}
      </Section>
    </div>
  );
}
