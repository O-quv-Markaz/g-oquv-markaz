import { ArrowLeft } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { StudyTracker } from "@/components/learning/bits";
import { MaterialViewer } from "@/components/learning/MaterialViewer";
import { Link } from "@/i18n/navigation";
import { accessibleMaterial } from "@/lib/content-access";
import { materialPage } from "@/lib/learn-views";
import { getNow } from "@/lib/now";
import { requireUser } from "@/lib/session";

export default async function MaterialPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  const allowed = await accessibleMaterial(user, id);
  if (!allowed) notFound();
  const m = (await materialPage(user, allowed, getNow()))!;
  const t = await getTranslations("lrn");
  return (
    <div className="mx-auto max-w-4xl space-y-4" data-testid="material-page">
      <StudyTracker kind="material" id={m.id} />
      <Link href="/library" className="inline-flex items-center gap-2 font-display font-semibold text-primary"><ArrowLeft className="h-4 w-4" />{t("lib.back")}</Link>
      <header>
        <h1 className="text-balance text-3xl font-bold sm:text-4xl" data-testid="material-title">{m.title}</h1>
        <p className="mt-2 flex flex-wrap items-center gap-2 text-sm font-semibold">
          <span data-grow className="rounded-full bg-primary/15 px-2.5 py-0.5 text-primary">{t(`type.${m.type}` as never)}</span>
          {m.level && <span data-grow className="rounded-full bg-mint/20 px-2.5 py-0.5 text-[#058a68] dark:text-mint">{m.level}</span>}
          <span data-grow className="rounded-full bg-sun/30 px-2.5 py-0.5 text-[#8a6100] dark:text-sun">{t(`skill.${m.skill}` as never)}</span>
          <span className="text-muted">{t("lib.by", { name: m.createdBy.fullName })}</span>
        </p>
        {m.description && <p className="mt-3 max-w-3xl text-muted">{m.description}</p>}
      </header>
      <MaterialViewer isStudent m={{ id: m.id, title: m.title, description: m.description, type: m.type, url: m.url, allowDownload: m.allowDownload, sizeBytes: m.sizeBytes, createdAt: m.createdAt.toISOString() }} />
    </div>
  );
}
