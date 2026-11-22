import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { requireCan } from "@/components/admin/guard";
import { LessonEditor } from "@/components/learning/LessonEditor";
import { materialWhere } from "@/lib/content-access";
import { db } from "@/lib/db";
import { materialRefs, parseBlocks } from "@/lib/learn-core";
import { lessonForEditor } from "@/lib/learn-views";
import { requireUser } from "@/lib/session";

export default async function LessonEditorPage({ params }: { params: Promise<{ locale: string; id: string; lessonId: string }> }) {
  const { locale, id, lessonId } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const l = await lessonForEditor(lessonId);
  if (!l || l.unit.course.id !== id) notFound();
  requireCan(user, "content:edit", locale, { createdById: l.unit.course.createdById });
  const blocks = parseBlocks(l.blocks);
  const refs = materialRefs(blocks);
  const mats = refs.length ? await db.material.findMany({ where: { id: { in: refs }, ...(await materialWhere(user)) }, select: { id: true, title: true, type: true, sizeBytes: true, allowDownload: true } }) : [];
  return (
    <LessonEditor courseId={id} lesson={{ id: l.id, title: l.title, estimatedMinutes: l.estimatedMinutes, status: l.status }} initialBlocks={blocks.blocks}
      initialVocab={l.vocabulary.map((v) => ({ word: v.word, translationUz: v.translationUz, translationRu: v.translationRu, example: v.example }))} materials={Object.fromEntries(mats.map((m) => [m.id, m]))} />
  );
}
