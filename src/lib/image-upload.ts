import "server-only";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "./db";
import { MAX_UPLOAD_BYTES, processImage, sniffImage } from "./images";
import { keyFromUrl, storage, urlForKey } from "./storage";

export const IMAGE_KINDS = { avatar: { folder: "avatars", field: "avatarUrl" }, cover: { folder: "covers", field: "coverUrl" } } as const;
export type ImageKind = keyof typeof IMAGE_KINDS;

/** Shared upload pipeline (profile + admin-managed avatars): real type check, resize, WebP, delete the old file. */
export async function storeUserImage(req: Request, targetUserId: string, kind: ImageKind) {
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "noFile" }, { status: 400 });
  if (file.size > MAX_UPLOAD_BYTES) return NextResponse.json({ error: "tooLarge" }, { status: 413 });
  const buf = Buffer.from(await file.arrayBuffer());
  if (!sniffImage(buf)) return NextResponse.json({ error: "badType" }, { status: 415 });
  let out: Buffer;
  try {
    out = await processImage(buf, kind);
  } catch {
    return NextResponse.json({ error: "badType" }, { status: 415 });
  }
  const { folder, field } = IMAGE_KINDS[kind];
  const target = await db.user.findUnique({ where: { id: targetUserId }, select: { avatarUrl: true, coverUrl: true } });
  if (!target) return NextResponse.json({ error: "notFound" }, { status: 404 });
  const key = `${folder}/${targetUserId}/${randomUUID()}.webp`;
  await storage.put(key, out);
  const old = keyFromUrl(target[field]);
  const url = urlForKey(key);
  await db.user.update({ where: { id: targetUserId }, data: { [field]: url } });
  if (old) await storage.delete(old);
  return NextResponse.json({ url });
}
