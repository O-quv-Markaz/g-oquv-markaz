"use server";

import { revalidatePath } from "next/cache";
import { fail, staffActor } from "@/lib/action-utils";
import { audit } from "@/lib/audit";
import { materialWhere } from "@/lib/content-access";
import { db } from "@/lib/db";
import { LESSON_BLOCKS_VERSION, UPLOAD_KEY, kindOfExt, materialRefs, mimeOfExt, searchTextOf, stringifyBlocks, toEmbedUrl, toSafeLink, type Block } from "@/lib/learn-core";
import { courseInput, lessonInput, lessonStatus, materialInput } from "@/lib/learn-validation";
import { can } from "@/lib/permissions";
import type { CurrentUser } from "@/lib/session";
import { storage } from "@/lib/storage";
import { z } from "zod";

type Errors = Record<string, string>;
type Fail = { ok: false; errors: Errors };
const refresh = () => revalidatePath("/", "layout");
const zodErrors = (e: { issues: { path: PropertyKey[]; message: string }[] }): Fail => ({ ok: false, errors: Object.fromEntries(e.issues.map((i) => [i.path.join(".") || "form", i.message])) });

/** Visibility + group rules shared by materials and courses: ALL is admin-only; a teacher assigns only to their OWN groups. */
async function checkAssignment(actor: CurrentUser, visibility: string, groupIds: string[]): Promise<string | null> {
  if (visibility === "ALL" && !can(actor, "content:visibilityAll")) return "forbidden";
  const ids = [...new Set(visibility === "GROUPS" ? groupIds : [])];
  if (!ids.length) return null;
  const groups = await db.group.findMany({ where: { id: { in: ids }, status: { not: "ARCHIVED" } }, select: { teacherId: true } });
  if (groups.length !== ids.length) return "groupInvalid";
  return can(actor, "content:assign", { targetTeacherIds: groups.map((g) => g.teacherId) }) ? null : "forbidden";
}

/** An uploaded key is accepted only in its exact shape, owned by the caller (admins: any uploader), and only when the file really exists. */
async function checkUploadKey(actor: CurrentUser, key: string) {
  const m = UPLOAD_KEY.exec(key);
  if (!m || (m[1] !== actor.id && actor.role !== "ADMIN")) return null;
  const size = await storage.size(key);
  return size === null ? null : { ext: m[3]!, size, kind: kindOfExt(m[3]!) };
}

// ---------------------------------------------------------------- materials
export async function saveMaterialAction(input: unknown): Promise<{ ok: true; id: string } | Fail> {
  const actor = await staffActor();
  if (!actor || !can(actor, "content:create")) return fail("forbidden");
  const parsed = materialInput.safeParse(input);
  if (!parsed.success) return zodErrors(parsed.error);
  const d = parsed.data;
  const existing = d.id ? await db.material.findUnique({ where: { id: d.id } }) : null;
  if (d.id && !existing) return fail("notFound");
  if (existing && !can(actor, "content:edit", { createdById: existing.createdById })) return fail("forbidden");
  const bad = await checkAssignment(actor, d.visibility, d.groupIds);
  if (bad) return fail(bad, "visibility");

  let storagePath: string | null = existing?.storagePath ?? null, mimeType = existing?.mimeType ?? null, sizeBytes = existing?.sizeBytes ?? 0, url: string | null = null, originalName = existing?.originalName ?? null;
  const isFile = d.type === "PDF" || d.type === "DOCUMENT" || d.type === "AUDIO" || d.type === "IMAGE";
  if (isFile) {
    if (d.fileKey && d.fileKey !== existing?.storagePath) {
      const k = await checkUploadKey(actor, d.fileKey);
      if (!k || k.kind !== d.type) return fail("fileInvalid", "file");
      storagePath = d.fileKey; mimeType = mimeOfExt(k.ext); sizeBytes = k.size; originalName = d.originalName;
    } else if (!existing?.storagePath || existing.type !== d.type) return fail("fileRequired", "file");
  } else if (d.type === "VIDEO_LINK") {
    const e = toEmbedUrl(d.url ?? "");
    if (!e) return fail("videoUrlInvalid", "url");
    url = e.url; storagePath = null; mimeType = null; sizeBytes = 0; originalName = null;
  } else {
    const l = toSafeLink(d.url ?? "");
    if (!l) return fail("linkInvalid", "url");
    url = l; storagePath = null; mimeType = null; sizeBytes = 0; originalName = null;
  }
  let coverPath = existing?.coverPath ?? null;
  if (d.removeCover) coverPath = null;
  if (d.coverKey && d.coverKey !== existing?.coverPath) {
    const k = await checkUploadKey(actor, d.coverKey);
    if (!k || k.ext !== "webp") return fail("fileInvalid", "cover");
    coverPath = d.coverKey;
  }
  const data = {
    title: d.title, description: d.description, type: d.type, category: d.category, skill: d.skill, level: d.level, language: d.language,
    storagePath, url, mimeType, originalName, sizeBytes, coverPath, allowDownload: d.allowDownload, status: d.status, visibility: d.visibility,
    searchText: searchTextOf(d.title, d.description, originalName),
  };
  const id = await db.$transaction(async (tx) => {
    const row = existing ? await tx.material.update({ where: { id: existing.id }, data }) : await tx.material.create({ data: { ...data, createdById: actor.id } });
    await tx.materialGroup.deleteMany({ where: { materialId: row.id } });
    const gids = d.visibility === "GROUPS" ? [...new Set(d.groupIds)] : [];
    if (gids.length) await tx.materialGroup.createMany({ data: gids.map((groupId) => ({ materialId: row.id, groupId })) });
    await audit({ actorId: actor.id, action: existing ? "material.update" : "material.create", entityType: "Material", entityId: row.id, metadata: { type: d.type, status: d.status, visibility: d.visibility } }, tx);
    return row.id;
  });
  // files that were replaced are no longer referenced
  if (existing?.storagePath && existing.storagePath !== storagePath) await storage.delete(existing.storagePath);
  if (existing?.coverPath && existing.coverPath !== coverPath) await storage.delete(existing.coverPath);
  refresh();
  return { ok: true, id };
}

async function ownMaterial(id: string) {
  const actor = await staffActor();
  if (!actor) return { actor: null, m: null } as const;
  const m = await db.material.findUnique({ where: { id } });
  return { actor, m: m && can(actor, "content:edit", { createdById: m.createdById }) ? m : null } as const;
}

export async function setMaterialStatusAction(id: string, status: "DRAFT" | "PUBLISHED" | "ARCHIVED"): Promise<{ ok: true } | Fail> {
  if (!["DRAFT", "PUBLISHED", "ARCHIVED"].includes(status)) return fail("badRequest");
  const { actor, m } = await ownMaterial(id);
  if (!actor || !m) return fail("forbidden");
  await db.material.update({ where: { id }, data: { status } });
  await audit({ actorId: actor.id, action: `material.${status.toLowerCase()}`, entityType: "Material", entityId: id });
  refresh();
  return { ok: true };
}

/** Permanent removal: the row, the group links, the lesson links and the stored files. */
export async function deleteMaterialAction(id: string): Promise<{ ok: true } | Fail> {
  const { actor, m } = await ownMaterial(id);
  if (!actor || !m) return fail("forbidden");
  await db.$transaction(async (tx) => { await tx.material.delete({ where: { id } }); await audit({ actorId: actor.id, action: "material.delete", entityType: "Material", entityId: id, metadata: { title: m.title } }, tx); });
  if (m.storagePath) await storage.delete(m.storagePath);
  if (m.coverPath) await storage.delete(m.coverPath);
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------- courses
export async function saveCourseAction(input: unknown): Promise<{ ok: true; id: string } | Fail> {
  const actor = await staffActor();
  if (!actor || !can(actor, "content:create")) return fail("forbidden");
  const parsed = courseInput.safeParse(input);
  if (!parsed.success) return zodErrors(parsed.error);
  const d = parsed.data;
  const existing = d.id ? await db.course.findUnique({ where: { id: d.id } }) : null;
  if (d.id && !existing) return fail("notFound");
  if (existing && !can(actor, "content:edit", { createdById: existing.createdById })) return fail("forbidden");
  const bad = await checkAssignment(actor, d.visibility, d.groupIds);
  if (bad) return fail(bad, "visibility");
  let coverPath = existing?.coverPath ?? null;
  if (d.removeCover) coverPath = null;
  if (d.coverKey && d.coverKey !== existing?.coverPath) {
    const k = await checkUploadKey(actor, d.coverKey);
    if (!k || k.ext !== "webp") return fail("fileInvalid", "cover");
    coverPath = d.coverKey;
  }
  const data = { title: d.title, description: d.description, level: d.level, language: d.language, visibility: d.visibility, coverPath, searchText: searchTextOf(d.title, d.description) };
  const id = await db.$transaction(async (tx) => {
    const row = existing ? await tx.course.update({ where: { id: existing.id }, data }) : await tx.course.create({ data: { ...data, createdById: actor.id } });
    await tx.courseGroup.deleteMany({ where: { courseId: row.id } });
    const gids = d.visibility === "GROUPS" ? [...new Set(d.groupIds)] : [];
    if (gids.length) await tx.courseGroup.createMany({ data: gids.map((groupId) => ({ courseId: row.id, groupId })) });
    await audit({ actorId: actor.id, action: existing ? "course.update" : "course.create", entityType: "Course", entityId: row.id, metadata: { visibility: d.visibility, groups: gids.length } }, tx);
    return row.id;
  });
  if (existing?.coverPath && existing.coverPath !== coverPath) await storage.delete(existing.coverPath);
  refresh();
  return { ok: true, id };
}

async function editableCourse(courseId: string) {
  const actor = await staffActor();
  if (!actor) return { actor: null, course: null } as const;
  const course = await db.course.findUnique({ where: { id: courseId } });
  return { actor, course: course && can(actor, "content:edit", { createdById: course.createdById }) ? course : null } as const;
}

export async function setCourseStatusAction(courseId: string, status: "DRAFT" | "PUBLISHED" | "ARCHIVED"): Promise<{ ok: true } | Fail> {
  if (!["DRAFT", "PUBLISHED", "ARCHIVED"].includes(status)) return fail("badRequest");
  const { actor, course } = await editableCourse(courseId);
  if (!actor || !course) return fail("forbidden");
  if (status === "PUBLISHED" && (await db.lesson.count({ where: { status: "PUBLISHED", unit: { courseId } } })) === 0) return fail("needPublishedLesson");
  await db.course.update({ where: { id: courseId }, data: { status } });
  await audit({ actorId: actor.id, action: `course.${status.toLowerCase()}`, entityType: "Course", entityId: courseId });
  refresh();
  return { ok: true };
}

export async function deleteCourseAction(courseId: string): Promise<{ ok: true } | Fail> {
  const { actor, course } = await editableCourse(courseId);
  if (!actor || !course) return fail("forbidden");
  await db.$transaction(async (tx) => { await tx.course.delete({ where: { id: courseId } }); await audit({ actorId: actor.id, action: "course.delete", entityType: "Course", entityId: courseId, metadata: { title: course.title } }, tx); });
  if (course.coverPath) await storage.delete(course.coverPath);
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------- units and lessons
const title = z.string().trim().min(2, { error: "titleRequired" }).max(160, { error: "tooLong" });

export async function addUnitAction(courseId: string, input: unknown): Promise<{ ok: true; id: string } | Fail> {
  const { actor, course } = await editableCourse(courseId);
  if (!actor || !course) return fail("forbidden");
  const t = title.safeParse(input);
  if (!t.success) return fail("titleRequired");
  const max = await db.courseUnit.aggregate({ where: { courseId }, _max: { order: true } });
  const u = await db.courseUnit.create({ data: { courseId, title: t.data, order: (max._max.order ?? -1) + 1 } });
  refresh();
  return { ok: true, id: u.id };
}

async function editableUnit(unitId: string) {
  const unit = await db.courseUnit.findUnique({ where: { id: unitId } });
  if (!unit) return { actor: null, unit: null } as const;
  const { actor, course } = await editableCourse(unit.courseId);
  return { actor, unit: course ? unit : null } as const;
}
async function editableLesson(lessonId: string) {
  const lesson = await db.lesson.findUnique({ where: { id: lessonId }, include: { unit: true } });
  if (!lesson) return { actor: null, lesson: null } as const;
  const { actor, course } = await editableCourse(lesson.unit.courseId);
  return { actor, lesson: course ? lesson : null } as const;
}

export async function renameUnitAction(unitId: string, input: unknown): Promise<{ ok: true } | Fail> {
  const { unit } = await editableUnit(unitId);
  const t = title.safeParse(input);
  if (!unit) return fail("forbidden");
  if (!t.success) return fail("titleRequired");
  await db.courseUnit.update({ where: { id: unitId }, data: { title: t.data } });
  refresh();
  return { ok: true };
}
export async function deleteUnitAction(unitId: string): Promise<{ ok: true } | Fail> {
  const { unit } = await editableUnit(unitId);
  if (!unit) return fail("forbidden");
  await db.courseUnit.delete({ where: { id: unitId } });
  refresh();
  return { ok: true };
}
export async function reorderUnitsAction(courseId: string, orderedIds: string[]): Promise<{ ok: true } | Fail> {
  const { actor, course } = await editableCourse(courseId);
  if (!actor || !course) return fail("forbidden");
  const units = await db.courseUnit.findMany({ where: { courseId }, select: { id: true } });
  if (orderedIds.length !== units.length || !orderedIds.every((i) => units.some((u) => u.id === i))) return fail("badRequest");
  await db.$transaction(orderedIds.map((id, order) => db.courseUnit.update({ where: { id }, data: { order } })));
  refresh();
  return { ok: true };
}

const EMPTY = JSON.stringify({ v: LESSON_BLOCKS_VERSION, blocks: [] });
export async function addLessonAction(unitId: string, input: unknown): Promise<{ ok: true; id: string } | Fail> {
  const { unit } = await editableUnit(unitId);
  if (!unit) return fail("forbidden");
  const t = title.safeParse(input);
  if (!t.success) return fail("titleRequired");
  const max = await db.lesson.aggregate({ where: { unitId }, _max: { order: true } });
  const l = await db.lesson.create({ data: { unitId, title: t.data, order: (max._max.order ?? -1) + 1, blocks: EMPTY, searchText: searchTextOf(t.data) } });
  refresh();
  return { ok: true, id: l.id };
}
export async function reorderLessonsAction(unitId: string, orderedIds: string[]): Promise<{ ok: true } | Fail> {
  const { unit } = await editableUnit(unitId);
  if (!unit) return fail("forbidden");
  const lessons = await db.lesson.findMany({ where: { unitId }, select: { id: true } });
  if (orderedIds.length !== lessons.length || !orderedIds.every((i) => lessons.some((l) => l.id === i))) return fail("badRequest");
  await db.$transaction(orderedIds.map((id, order) => db.lesson.update({ where: { id }, data: { order } })));
  refresh();
  return { ok: true };
}
export async function deleteLessonAction(lessonId: string): Promise<{ ok: true } | Fail> {
  const { lesson } = await editableLesson(lessonId);
  if (!lesson) return fail("forbidden");
  await db.lesson.delete({ where: { id: lessonId } });
  refresh();
  return { ok: true };
}
export async function setLessonStatusAction(lessonId: string, status: unknown): Promise<{ ok: true } | Fail> {
  const s = lessonStatus.safeParse(status);
  const { lesson } = await editableLesson(lessonId);
  if (!lesson || !s.success) return fail("forbidden");
  await db.lesson.update({ where: { id: lessonId }, data: { status: s.data } });
  refresh();
  return { ok: true };
}
/** Copies a lesson (blocks, vocabulary, linked files) right after the original, as a DRAFT. */
export async function duplicateLessonAction(lessonId: string): Promise<{ ok: true; id: string } | Fail> {
  const { lesson } = await editableLesson(lessonId);
  if (!lesson) return fail("forbidden");
  const [vocab, links, siblings] = await Promise.all([db.vocabularyItem.findMany({ where: { lessonId } }), db.lessonMaterial.findMany({ where: { lessonId } }), db.lesson.findMany({ where: { unitId: lesson.unitId }, orderBy: { order: "asc" }, select: { id: true } })]);
  const copy = await db.$transaction(async (tx) => {
    const c = await tx.lesson.create({ data: { unitId: lesson.unitId, title: `${lesson.title} (copy)`.slice(0, 160), order: lesson.order + 1, estimatedMinutes: lesson.estimatedMinutes, status: "DRAFT", blocks: lesson.blocks, searchText: lesson.searchText } });
    if (vocab.length) await tx.vocabularyItem.createMany({ data: vocab.map((v) => ({ lessonId: c.id, order: v.order, word: v.word, translationUz: v.translationUz, translationRu: v.translationRu, example: v.example })) });
    if (links.length) await tx.lessonMaterial.createMany({ data: links.map((l) => ({ lessonId: c.id, materialId: l.materialId })) });
    const ids = siblings.map((s) => s.id); ids.splice(ids.indexOf(lessonId) + 1, 0, c.id);
    for (const [order, id] of ids.entries()) await tx.lesson.update({ where: { id }, data: { order } });
    return c;
  });
  refresh();
  return { ok: true, id: copy.id };
}

/** Saves the content of one lesson: blocks (versioned JSON), vocabulary rows, the links to library files. Referenced files must be ones the editor may use. */
export async function saveLessonAction(input: unknown): Promise<{ ok: true } | Fail> {
  const parsed = lessonInput.safeParse(input);
  if (!parsed.success) return zodErrors(parsed.error);
  const d = parsed.data;
  const { actor, lesson } = await editableLesson(d.id);
  if (!actor || !lesson) return fail("forbidden");
  if (d.blocks.filter((b) => b.type === "vocabulary").length > 1) return fail("onlyOneVocabulary", "blocks");
  const blocks = { v: 1 as const, blocks: d.blocks as Block[] };
  const refs = materialRefs(blocks);
  if (refs.length) {
    const usable = await db.material.findMany({ where: { id: { in: refs }, ...(await materialWhere(actor)) }, select: { id: true } });
    if (usable.length !== refs.length) return fail("materialInvalid", "blocks");
  }
  const words = d.vocabulary.map((v) => v.word).join(" ");
  const textParts = d.blocks.flatMap((b) => (b.type === "text" || b.type === "callout" ? [b.markdown] : []));
  await db.$transaction(async (tx) => {
    await tx.lesson.update({ where: { id: d.id }, data: { title: d.title, estimatedMinutes: d.estimatedMinutes, blocks: stringifyBlocks(blocks), searchText: searchTextOf(d.title, ...textParts, words) } });
    await tx.vocabularyItem.deleteMany({ where: { lessonId: d.id } });
    if (d.vocabulary.length) await tx.vocabularyItem.createMany({ data: d.vocabulary.map((v, order) => ({ lessonId: d.id, order, ...v })) });
    await tx.lessonMaterial.deleteMany({ where: { lessonId: d.id, materialId: { notIn: refs } } });
    for (const materialId of refs) await tx.lessonMaterial.upsert({ where: { lessonId_materialId: { lessonId: d.id, materialId } }, create: { lessonId: d.id, materialId }, update: {} });
    await tx.course.update({ where: { id: lesson.unit.courseId }, data: { updatedAt: new Date() } });
  });
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------- library picker (lesson editor)
/** Library search for the lesson editor: only files the editor may use (own + published), a handful of rows. */
export async function searchMaterialsAction(q: unknown, types: unknown): Promise<{ id: string; title: string; type: string; level: string | null; sizeBytes: number }[]> {
  const actor = await staffActor();
  if (!actor) return [];
  const query = z.string().max(80).safeParse(q ?? "");
  const t = z.array(z.string()).max(6).safeParse(types ?? []);
  if (!query.success || !t.success) return [];
  const { libraryList } = await import("@/lib/learn-views");
  const r = await libraryList(actor, { q: query.data, ...(t.data.length === 1 ? { type: t.data[0] } : {}) });
  return r.rows.filter((m) => (t.data.length ? t.data.includes(m.type) : true)).slice(0, 12).map((m) => ({ id: m.id, title: m.title, type: m.type, level: m.level, sizeBytes: m.sizeBytes }));
}
