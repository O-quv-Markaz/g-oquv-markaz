"use client";

import { Archive, BarChart3, Copy, Pencil, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { createQuizAction, duplicateQuizAction, setQuizStatusAction } from "@/app/actions/quiz";
import { ClearFilters, EmptyState, FilterSelect, PageHeader, SearchBox } from "@/components/admin/common";
import { TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { Modal } from "@/components/ui/Modal";
import { Link, useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export interface QuizRow { id: string; title: string; status: string; level: string | null; skill: string; questions: number; groups: string[]; attempts: number; avg: number | null; closesAt: string | null }
const tone: Record<string, string> = { PUBLISHED: "bg-mint/20 text-[#058a68] dark:text-mint", DRAFT: "bg-sun/30 text-[#8a6100] dark:text-sun", ARCHIVED: "bg-line text-muted" };

export function QuizList({ rows, filtered }: { rows: QuizRow[]; filtered: boolean }) {
  const t = useTranslations("quiz.list");
  const tb = useTranslations("quiz.b");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [pending, start] = useTransition();
  function create(e: React.FormEvent) {
    e.preventDefault();
    start(async () => { const r = await createQuizAction(title); if (r.ok) router.push(`/admin/quizzes/${r.id}` as never); else toast.error(t("createError")); });
  }
  const add = <Button type="button" onClick={() => setOpen(true)} data-testid="add-quiz"><Plus className="h-5 w-5" />{t("add")}</Button>;
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} actions={add} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchBox placeholder={t("search")} />
        <FilterSelect param="status" label={t("status")} options={[{ value: "", label: t("allStatuses") }, ...["DRAFT", "PUBLISHED", "ARCHIVED"].map((s) => ({ value: s, label: tb(`status_${s}` as never) }))]} />
        {filtered && <ClearFilters />}
      </div>
      {rows.length === 0 ? <EmptyState title={filtered ? t("noMatch") : t("empty")} text={t("emptyText")} action={add} mood="happy" /> : (
        <div className="card overflow-x-auto" data-testid="quiz-table">
          <table className="w-full min-w-[720px] text-left">
            <thead><tr className="border-b border-line text-sm text-muted"><th className="p-4">{t("colQuiz")}</th><th className="p-4">{t("colGroups")}</th><th className="p-4">{t("colAttempts")}</th><th className="p-4">{t("colAvg")}</th><th className="p-4" /></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} className="border-b border-line/60 last:border-0" data-testid="quiz-row">
                <td className="p-4"><Link href={`/admin/quizzes/${r.id}` as never} className="font-display font-semibold hover:text-primary" data-testid="quiz-title">{r.title}</Link>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted"><span className={cn("rounded-full px-2.5 py-0.5 font-bold", tone[r.status])}>{tb(`status_${r.status}` as never)}</span>{r.level && <span>{r.level}</span>}<span>{t("questionsN", { n: r.questions })}</span></div></td>
                <td className="p-4 text-sm text-muted">{r.groups.join(", ") || "–"}</td>
                <td className="p-4 font-semibold">{r.attempts}</td>
                <td className="p-4 font-semibold">{r.avg === null ? "–" : `${r.avg}%`}</td>
                <td className="p-4"><div className="flex justify-end gap-1">
                  <Link href={`/admin/quizzes/${r.id}` as never} aria-label={t("edit")} title={t("edit")} className="grid h-9 w-9 place-items-center rounded-xl text-primary hover:bg-primary/10"><Pencil className="h-4 w-4" /></Link>
                  <Link href={`/admin/quizzes/${r.id}/results` as never} aria-label={t("results")} title={t("results")} data-testid="quiz-results-link" className="grid h-9 w-9 place-items-center rounded-xl text-primary hover:bg-primary/10"><BarChart3 className="h-4 w-4" /></Link>
                  <button type="button" aria-label={t("duplicate")} title={t("duplicate")} onClick={() => start(async () => { const x = await duplicateQuizAction(r.id); if (x.ok) { toast.success(tb("duplicated")); router.refresh(); } })} className="grid h-9 w-9 place-items-center rounded-xl hover:bg-surface-2"><Copy className="h-4 w-4" /></button>
                  {r.status !== "ARCHIVED" && <button type="button" aria-label={tb("archive")} title={tb("archive")} onClick={() => start(async () => { const x = await setQuizStatusAction(r.id, "ARCHIVED"); if (x.ok) { toast.success(tb("archived")); router.refresh(); } })} className="grid h-9 w-9 place-items-center rounded-xl hover:bg-surface-2"><Archive className="h-4 w-4" /></button>}
                </div></td>
              </tr>))}</tbody>
          </table>
        </div>
      )}
      <div className="mt-6 flex flex-wrap items-center gap-2 text-sm text-muted">{(["bank", "import", "ai", "live", "tabs", "export"] as const).map((k) => <span key={k} aria-disabled className="flex items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 shadow-soft">{t(`soon_${k}`)} <ComingSoon className="!px-2 !py-0 !text-[10px]" /></span>)}</div>
      <Modal open={open} onClose={() => !pending && setOpen(false)} title={t("newTitle")}>
        <form onSubmit={create} method="post" className="space-y-4">
          <TextInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("titlePlaceholder")} aria-label={t("titlePlaceholder")} maxLength={120} autoFocus data-testid="new-quiz-title" />
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setOpen(false)}>{t("cancel")}</Button><Button type="submit" loading={pending} disabled={!title.trim()} data-testid="new-quiz-create">{t("create")}</Button></div>
        </form>
      </Modal>
    </>
  );
}
