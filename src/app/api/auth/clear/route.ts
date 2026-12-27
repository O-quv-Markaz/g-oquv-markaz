import { NextResponse } from "next/server";
import { signOut } from "@/lib/auth";

/** Clears a stale session (e.g. user deleted) then sends the visitor to login. */
export async function GET(req: Request) {
  const loc = new URL(req.url).searchParams.get("locale");
  const locale = loc && ["en", "uz", "ru"].includes(loc) ? loc : "uz";
  await signOut({ redirect: false });
  return NextResponse.redirect(new URL(`/${locale}/login`, req.url));
}
