import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { MAX_UPLOAD_BYTES, processImage, sniffImage } from "@/lib/images";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { userForAction } from "@/lib/session";
import { keyFromUrl, storage, urlForKey } from "@/lib/storage";

const KINDS = { avatar: { folder: "avatars", field: "avatarUrl" }, cover: { folder: "covers", field: "coverUrl" } } as const;

export async function POST(req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  if (kind !== "avatar" && kind !== "cover") return NextResponse.json({ error: "notFound" }, { status: 404 });
  const user = await userForAction();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!rateLimit(`upload:${user.id}:${clientIp(req.headers)}`, 20, 10 * 60_000).ok) {
    return NextResponse.json({ error: "rateLimited" }, { status: 429 });
  }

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

  const { folder, field } = KINDS[kind];
  const key = `${folder}/${user.id}/${randomUUID()}.webp`;
  await storage.put(key, out);
  const old = keyFromUrl(user[field]);
  const url = urlForKey(key);
  await db.user.update({ where: { id: user.id }, data: { [field]: url } });
  if (old) await storage.delete(old); // delete the old file on replace
  return NextResponse.json({ url });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  if (kind !== "avatar" && kind !== "cover") return NextResponse.json({ error: "notFound" }, { status: 404 });
  const user = await userForAction();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { field } = KINDS[kind];
  const old = keyFromUrl(user[field]);
  await db.user.update({ where: { id: user.id }, data: { [field]: null } });
  if (old) await storage.delete(old);
  return NextResponse.json({ ok: true });
}
