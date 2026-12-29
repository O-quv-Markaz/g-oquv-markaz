import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { requireCan } from "@/components/admin/guard";
import { BookList } from "@/components/picture/BookList";
import { BookUpload } from "@/components/picture/BookUpload";
import { DocxImport } from "@/components/picture/DocxImport";
import { Link } from "@/i18n/navigation";
import { aiConfigured } from "@/lib/picture-ai";
import { listBooks, listExercises } from "@/lib/picture-db";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";

const tone: Record<string, string> = { PUBLISHED: "bg-mint/20 text-[#058a68] dark:text-mint", DRAFT: "bg-sun/25 text-[#8a6100] dark:text-sun", CONFIRMED: "bg-primary/15 text-primary", SELECTING: "bg-line/70 text-muted" };

/** Picture story, admin side: upload a book, pick a unit, follow the exercises. Only the admin gets here. */
export default async function PictureStoryAdminPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN"]);
  requireCan(user, "picture:manage", locale);
  const t = await getTranslations("ps");
  const [books, exercises] = await Promise.all([listBooks(user), listExercises(user)]);
  const keys = aiConfigured();
  return (
    <div className="space-y-6">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <div className="flex flex-wrap gap-2 text-sm font-bold" data-testid="ps-keys">
        <span className={cn("rounded-full px-3 py-1", keys.gemini ? "bg-mint/20 text-[#058a68] dark:text-mint" : "bg-pink/15 text-pink")}>{t("admin.keyGemini")}: {keys.gemini ? t("admin.keyOk") : t("admin.keyMissing")}</span>
        <span className={cn("rounded-full px-3 py-1", keys.images ? "bg-mint/20 text-[#058a68] dark:text-mint" : "bg-pink/15 text-pink")}>{t("admin.keyImages")}: {keys.images ? t("admin.keyOk") : t("admin.keyMissing")}</span>
      </div>
      <DocxImport />
      <BookUpload />
      <BookList books={(books ?? []).map((b) => ({ id: b.id, title: b.title, pages: b.pages, sections: b.sections.map((s) => ({ id: s.id, unit: s.unit, words: s._count.words, storyChars: s.storyText.length, scanned: s.source === "TESSERACT", warnings: s.warnings ? s.warnings.split(",") : [], exercises: s._count.exercises })) }))} />
      <section className="card p-5 sm:p-6">
        <h2 className="mb-3 text-xl font-semibold">{t("admin.exercises")}</h2>
        {(exercises ?? []).length === 0 ? <p className="text-muted" data-testid="ps-no-exercises">{t("admin.noExercises")}</p> : (
          <ul className="divide-y divide-line/70" data-testid="ps-exercises">
            {(exercises ?? []).map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <Link href={`/admin/picture-story/${e.id}`} className="font-display font-semibold hover:underline" data-testid={`ps-ex-${e.id}`}>{e.title}</Link>
                  <p className="text-sm text-muted">{t("admin.exFacts", { items: e.items, attempts: e.attempts })}{e.groups.length > 0 && ` · ${e.groups.join(", ")}`}</p>
                </div>
                <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold", tone[e.status] ?? tone.SELECTING)}>{t(`status.${e.status}` as never)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
