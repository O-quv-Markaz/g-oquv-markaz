"use client";

import { FileText, Trash2, Wand2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { createExerciseAction, deleteBookAction } from "@/app/actions/picture-story";
import { ConfirmDialog } from "@/components/admin/common";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";
import { ScanTextEditor } from "./ScanTextEditor";

export interface BookRow { id: string; title: string; pages: number; sections: { id: string; unit: number; words: number; storyChars: number; scanned?: boolean; warnings: string[]; exercises: number }[] }

/** Books with their units. "Make exercise" picks that unit: the system chooses the sentences by itself. */
export function BookList({ books }: { books: BookRow[] }) {
  const t = useTranslations("ps");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [del, setDel] = useState<BookRow | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);

  function make(sectionId: string) {
    setBusy(sectionId);
    start(async () => {
      const r = await createExerciseAction(sectionId);
      setBusy(null);
      if (r.ok && "id" in r) router.push(`/admin/picture-story/${r.id}`);
      else toast.error(t(`err.${"code" in r ? r.code : "failed"}` as never));
    });
  }

  return (
    <div className="space-y-5" data-testid="ps-books">
      {books.map((b) => (
        <section key={b.id} className="card p-5 sm:p-6" data-testid={`ps-book-${b.id}`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-semibold">{b.title} {b.pages > 0 && <span className="text-sm font-normal text-muted">· {t("admin.pages", { n: b.pages })}</span>}</h3>
            <button type="button" onClick={() => setDel(b)} aria-label={t("admin.deleteBook")} title={t("admin.deleteBook")} className="grid h-9 w-9 place-items-center rounded-xl text-pink hover:bg-pink/10"><Trash2 className="h-4 w-4" /></button>
          </div>
          <ul className="divide-y divide-line/70">
            {b.sections.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-display font-semibold">{t("admin.unit", { n: s.unit })}</p>
                  <p className="text-sm text-muted">{t("admin.unitFacts", { words: s.words, chars: s.storyChars })}{s.exercises > 0 && ` · ${t("admin.exercisesMade", { n: s.exercises })}`}</p>
                  {s.warnings.length > 0 && <p className="text-sm font-semibold text-[#8a6100] dark:text-sun">{s.warnings.map((w) => t(`admin.warn.${w}` as never)).join(" · ")}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                {s.scanned && <Button type="button" variant="ghost" onClick={() => setViewing(s.id)} data-testid={`ps-viewtext-${s.unit}`}><FileText className="h-4 w-4" />{t("scan.view")}</Button>}
                <Button type="button" variant="ghost" loading={busy === s.id && pending} disabled={pending || s.words === 0 || s.storyChars === 0} onClick={() => make(s.id)} data-testid={`ps-make-${s.unit}`}>{!(busy === s.id && pending) && <Wand2 className="h-4 w-4" />}{t("admin.make")}</Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <ScanTextEditor sectionId={viewing} onClose={() => setViewing(null)} />
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} title={t("admin.deleteBook")} text={t("admin.deleteBookText", { title: del?.title ?? "" })} confirmLabel={t("admin.delete")} danger
        onConfirm={async () => { const r = await deleteBookAction(del!.id); if (r.ok) { toast.success(t("admin.deleted")); setDel(null); router.refresh(); } else toast.error(t(`err.${"code" in r ? r.code : "failed"}` as never)); }} />
    </div>
  );
}
