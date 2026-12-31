"use client";

import { BookOpen, Pencil, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { addCategoryAction, deleteQuestionAction, generateFromBookAction, saveQuestionAction } from "@/app/actions/games";
import { ConfirmDialog } from "@/components/admin/common";
import { Field, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";
import { CELL_POINTS, LEVELS } from "@/lib/game-core";
import { QuestionImport } from "./QuestionImport";
import { selectCls, useGameToast } from "./shared";

interface Q { options: string; id: string; categoryId: string; level: string; difficulty: number; points: number; text: string; answer: string; kind: string; category: { name: string } }
interface Book { id: string; title: string; number: number | null; units: number[] }
const empty = { id: undefined as string | undefined, categoryId: "", level: "BEGINNER", difficulty: 1, points: 100, text: "", answer: "" };

/** The question bank: add / edit by hand, new categories, and questions made from the word lists of an Essential book (book + unit range). */
export function QuestionBank({ questions, categories, books, level, categoryId }: { questions: Q[]; categories: { id: string; name: string }[]; books: Book[]; level?: string; categoryId?: string }) {
  const t = useTranslations("games");
  const tf = t as unknown as (key: string) => string;
  const router = useRouter();
  const check = useGameToast();
  const [form, setForm] = useState({ ...empty, categoryId: categories[0]?.id ?? "" });
  const [cat, setCat] = useState("");
  const [del, setDel] = useState<string | null>(null);
  const [book, setBook] = useState({ bookId: books[0]?.id ?? "", from: 1, to: 1, level: "BEGINNER", categoryId: categories[0]?.id ?? "" });
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await saveQuestionAction(form);
    setBusy(false);
    if (check(r)) { toast.success(t("saved")); setForm({ ...empty, categoryId: form.categoryId, level: form.level }); router.refresh(); }
  }
  async function addCat() {
    if (!cat.trim()) return;
    const r = await addCategoryAction(cat);
    if (check(r)) { setCat(""); router.refresh(); }
  }
  async function fromBook() {
    setBusy(true);
    const r = await generateFromBookAction({ bookId: book.bookId, levelFrom: book.from, levelTo: book.to, level: book.level, categoryId: book.categoryId });
    setBusy(false);
    if (check(r) && r.ok) { toast.success(t("bank.made", { n: r.created ?? 0, m: r.skipped ?? 0 })); router.refresh(); }
  }
  const cur = books.find((b) => b.id === book.bookId);
  const url = (p: Record<string, string>) => `?${new URLSearchParams({ ...(level ? { level } : {}), ...(categoryId ? { cat: categoryId } : {}), ...p }).toString()}`;

  return (
    <div className="space-y-6" data-testid="game-bank">
      <div className="flex justify-end"><QuestionImport /></div>
      <div className="grid gap-4 lg:grid-cols-2">
        <form onSubmit={save} className="card space-y-3 p-4" data-testid="game-q-form">
          <h3 className="font-display font-semibold">{form.id ? t("bank.edit") : t("bank.add")}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("bank.category")}><select className={selectCls} value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <Field label={t("comp.level")}><select className={selectCls} value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value })}>{LEVELS.map((l) => <option key={l} value={l}>{tf(`levels.${l}`)}</option>)}</select></Field>
            <Field label={t("bank.points")}><select className={selectCls} value={form.points} onChange={(e) => setForm({ ...form, points: Number(e.target.value) })}>{CELL_POINTS.map((p) => <option key={p} value={p}>{p}</option>)}</select></Field>
            <Field label={t("bank.difficulty")}><select className={selectCls} value={form.difficulty} onChange={(e) => setForm({ ...form, difficulty: Number(e.target.value) })}>{[1, 2, 3, 4, 5].map((d) => <option key={d} value={d}>{tf(`bank.diff${d}`)}</option>)}</select></Field>
          </div>
          <Field label={t("bank.question")}><TextInput value={form.text} maxLength={500} required onChange={(e) => setForm({ ...form, text: e.target.value })} data-testid="game-q-text" /></Field>
          <Field label={t("bank.answer")}><TextInput value={form.answer} maxLength={300} required onChange={(e) => setForm({ ...form, answer: e.target.value })} data-testid="game-q-answer" /></Field>
          <div className="flex gap-2">
            <Button type="submit" loading={busy} data-testid="game-q-save">{t("save")}</Button>
            {form.id && <Button type="button" variant="ghost" onClick={() => setForm({ ...empty, categoryId: form.categoryId })}>{t("cancel")}</Button>}
          </div>
        </form>

        <div className="space-y-4">
          <div className="card space-y-3 p-4">
            <h3 className="font-display font-semibold">{t("bank.newCategory")}</h3>
            <div className="flex gap-2"><TextInput value={cat} maxLength={40} onChange={(e) => setCat(e.target.value)} placeholder={t("bank.categoryName")} data-testid="game-cat-name" /><Button type="button" variant="ghost" onClick={addCat} data-testid="game-cat-add"><Plus className="h-4 w-4" aria-hidden /></Button></div>
          </div>
          <div className="card space-y-3 p-4" data-testid="game-book">
            <h3 className="flex items-center gap-2 font-display font-semibold"><BookOpen className="h-5 w-5 text-primary" aria-hidden />{t("bank.fromBook")}</h3>
            {books.length === 0 ? <p className="text-sm text-muted">{t("bank.noBooks")}</p> : (
              <>
                <Field label={t("bank.book")}><select className={selectCls} value={book.bookId} onChange={(e) => setBook({ ...book, bookId: e.target.value })} data-testid="game-book-select">{books.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}</select></Field>
                <p className="text-xs text-muted">{t("bank.units")}: {cur?.units.join(", ") || "—"}</p>
                <div className="flex flex-wrap items-end gap-3">
                  <Field label={t("bank.unitFrom")}><TextInput type="number" min={1} max={60} value={book.from} onChange={(e) => setBook({ ...book, from: Number(e.target.value) || 1 })} className="w-24" /></Field>
                  <Field label={t("bank.unitTo")}><TextInput type="number" min={1} max={60} value={book.to} onChange={(e) => setBook({ ...book, to: Number(e.target.value) || 1 })} className="w-24" /></Field>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={t("comp.level")}><select className={selectCls} value={book.level} onChange={(e) => setBook({ ...book, level: e.target.value })}>{LEVELS.map((l) => <option key={l} value={l}>{tf(`levels.${l}`)}</option>)}</select></Field>
                  <Field label={t("bank.category")}><select className={selectCls} value={book.categoryId} onChange={(e) => setBook({ ...book, categoryId: e.target.value })}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
                </div>
                <p className="text-xs text-muted">{t("bank.bookHint")}</p>
                <Button type="button" onClick={fromBook} loading={busy} data-testid="game-book-make">{t("bank.make")}</Button>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">{t("bank.filter")}:</span>
        <select className="rounded-xl bg-surface px-3 py-1.5 ring-1 ring-line" value={level ?? ""} onChange={(e) => router.push(`/admin/games/questions${url({ level: e.target.value })}` as never)}>
          <option value="">{t("bank.allLevels")}</option>{LEVELS.map((l) => <option key={l} value={l}>{tf(`levels.${l}`)}</option>)}
        </select>
        <select className="rounded-xl bg-surface px-3 py-1.5 ring-1 ring-line" value={categoryId ?? ""} onChange={(e) => router.push(`/admin/games/questions${url({ cat: e.target.value })}` as never)}>
          <option value="">{t("bank.allCategories")}</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <span className="text-muted">{questions.length}</span>
      </div>
      <ul className="space-y-2" data-testid="game-q-list">
        {questions.map((q) => (
          <li key={q.id} className="card flex flex-wrap items-center gap-3 p-3" data-testid="game-q-row">
            <span className="rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-bold text-primary">{q.category.name}</span>
            <span className="rounded-full bg-line/70 px-2.5 py-0.5 text-xs font-bold">{tf(`levels.${q.level}`)} · {q.points}</span>
            <span className="min-w-0 flex-1 basis-60"><b>{q.text}</b><span className="text-muted"> → {q.answer}</span>{q.options && <span className="block text-xs text-muted">{t("bank.options")}: {(JSON.parse(q.options) as string[]).join(" | ")}</span>}</span>
            <button aria-label={t("bank.edit")} className="grid h-9 w-9 place-items-center rounded-xl hover:bg-line/60" onClick={() => { setForm({ id: q.id, categoryId: q.categoryId, level: q.level, difficulty: q.difficulty, points: q.points, text: q.text, answer: q.answer }); window.scrollTo({ top: 0, behavior: "smooth" }); }}><Pencil className="h-4 w-4" /></button>
            <button aria-label={t("delete")} className="grid h-9 w-9 place-items-center rounded-xl text-pink hover:bg-pink/10" onClick={() => setDel(q.id)}><Trash2 className="h-4 w-4" /></button>
          </li>
        ))}
        {questions.length === 0 && <li className="text-sm text-muted">{t("bank.empty")}</li>}
      </ul>
      <ConfirmDialog open={!!del} title={t("bank.deleteTitle")} text={t("bank.deleteText")} confirmLabel={t("delete")} danger onClose={() => setDel(null)} onConfirm={async () => { const r = await deleteQuestionAction(del!); setDel(null); if (check(r)) router.refresh(); }} />
    </div>
  );
}
