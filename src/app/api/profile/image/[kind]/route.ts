import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { storeUserImage } from "@/lib/image-upload";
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

  return storeUserImage(req, user.id, kind);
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
