"use client";

import { Download, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { ClearFilters, EmptyState, FilterSelect, PageHeader, Pagination, SearchBox } from "@/components/admin/common";
import { TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { flattenMetadata } from "@/lib/audit-core";

export interface AuditRow { id: string; at: string; actorId: string; actor: string; role: string; action: string; entityType: string; entityId: string; metadata: unknown }

export function AuditView({ rows, total, page, pages, options, filtered, from, to }: { rows: AuditRow[]; total: number; page: number; pages: number; options: { actions: string[]; types: string[]; actors: { id: string; name: string }[] }; filtered: boolean; from: string; to: string }) {
  const t = useTranslations("rep.audit");
  const locale = useLocale();
  const sp = useSearchParams();
  const [open, setOpen] = useState<AuditRow | null>(null);
  const fmt = new Intl.DateTimeFormat(locale === "uz" ? "uz-Latn-UZ" : locale === "ru" ? "ru-RU" : "en-GB", { dateStyle: "medium", timeStyle: "medium", timeZone: "Asia/Tashkent" });
  const q = new URLSearchParams(); sp.forEach((v, k) => { if (k !== "page") q.set(k, v); }); q.set("locale", locale);
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle", { n: total })} actions={<a href={`/api/audit/export?${q.toString()}`} download data-testid="audit-export"><Button type="button" variant="ghost"><Download className="h-4 w-4" />{t("export")}</Button></a>} />
      <div className="mb-4 flex flex-wrap items-center gap-3" data-testid="audit-filters">
        <SearchBox placeholder={t("search")} />
        <FilterSelect param="actor" label={t("actor")} options={[{ value: "", label: t("allActors") }, ...options.actors.map((a) => ({ value: a.id, label: a.name }))]} />
        <FilterSelect param="action" label={t("action")} options={[{ value: "", label: t("allActions") }, ...options.actions.map((a) => ({ value: a, label: a }))]} />
        <FilterSelect param="entityType" label={t("entity")} options={[{ value: "", label: t("allEntities") }, ...options.types.map((a) => ({ value: a, label: a }))]} />
        <form method="get" className="flex flex-wrap items-center gap-2">
          {[...sp.entries()].filter(([k]) => !["from", "to", "page"].includes(k)).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          <TextInput type="date" name="from" defaultValue={from} aria-label={t("from")} className="!w-auto" data-testid="audit-from" /><TextInput type="date" name="to" defaultValue={to} aria-label={t("to")} className="!w-auto" data-testid="audit-to" />
          <Button type="submit" variant="ghost" data-testid="audit-apply">{t("apply")}</Button>
        </form>
        {filtered && <ClearFilters />}
      </div>
      {rows.length === 0 ? <EmptyState title={t("empty")} text={t("emptyText")} /> : (
        <>
          <div className="card overflow-x-auto"><table className="w-full min-w-[820px] text-left text-sm" data-testid="audit-table">
            <thead className="bg-surface-2 font-display text-muted"><tr><th className="p-3">{t("cols.at")}</th><th className="p-3">{t("cols.actor")}</th><th className="p-3">{t("cols.action")}</th><th className="p-3">{t("cols.entityType")}</th><th className="p-3">{t("cols.details")}</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} className="cursor-pointer border-t border-line/60 hover:bg-primary/5" onClick={() => setOpen(r)} data-testid="audit-row" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") setOpen(r); }}>
                <td className="whitespace-nowrap p-3">{fmt.format(new Date(r.at))}</td><td className="p-3 font-semibold">{r.actor}</td><td className="p-3"><code className="rounded bg-surface-2 px-1.5 py-0.5" data-testid="audit-action">{r.action}</code></td><td className="p-3">{r.entityType}</td>
                <td className="max-w-xs truncate p-3 text-muted">{flattenMetadata(r.metadata) || "–"}</td></tr>))}</tbody></table></div>
          <Pagination page={page} pages={pages} total={total} />
        </>
      )}
      <Modal open={!!open} onClose={() => setOpen(null)} title={t("details")} wide>
        {open && (
          <div className="space-y-3 text-sm" data-testid="audit-drawer">
            <dl className="grid gap-2 sm:grid-cols-2">{([["cols.at", fmt.format(new Date(open.at))], ["cols.actor", `${open.actor} (${open.role})`], ["cols.action", open.action], ["cols.entityType", open.entityType], ["cols.entityId", open.entityId]] as const).map(([k, v]) => <div key={k} className="rounded-2xl bg-surface-2 p-3"><dt className="text-xs text-muted">{t(k as never)}</dt><dd className="break-all font-semibold">{v}</dd></div>)}</dl>
            <div><p className="mb-1 font-display font-semibold">{t("cols.details")}</p><pre className="max-h-72 overflow-auto rounded-2xl bg-surface-2 p-3 text-xs" data-testid="audit-json">{JSON.stringify(open.metadata, null, 2)}</pre></div>
            <p className="text-xs text-muted">{t("redactNote")}</p>
            <div className="flex justify-end"><Button type="button" variant="ghost" onClick={() => setOpen(null)}><X className="h-4 w-4" />{t("close")}</Button></div>
          </div>
        )}
      </Modal>
    </>
  );
}
