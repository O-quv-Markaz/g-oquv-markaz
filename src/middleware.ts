import NextAuth from "next-auth";
import createIntlMiddleware from "next-intl/middleware";
import { NextResponse } from "next/server";
import { decideAccess, safeCallback } from "./lib/access";
import { authConfig } from "./lib/auth.config";
import { routing } from "./i18n/routing";

const intl = createIntlMiddleware({ ...routing, localeDetection: false });
const { auth } = NextAuth(authConfig);

const localeRe = /^\/(en|uz|ru)(?=\/|$)/;

export default auth((req) => {
  const { pathname, search } = req.nextUrl;
  const match = localeRe.exec(pathname);

  // No locale in the URL: the saved choice (cookie) wins, otherwise the default (Uzbek). Never Accept-Language.
  if (!match) {
    const saved = req.cookies.get("NEXT_LOCALE")?.value;
    const locale = routing.locales.includes(saved as never) ? saved : routing.defaultLocale;
    return NextResponse.redirect(new URL(`/${locale}${pathname === "/" ? "" : pathname}${search}`, req.url));
  }

  const locale = match[1]!;
  const inner = pathname.slice(match[0].length) || "/";
  const role = req.auth?.user?.role ?? null;
  const decision = decideAccess(inner, role);

  if (decision.type === "redirect") {
    const url = new URL(`/${locale}${decision.to}`, req.url);
    if (decision.to === "/login") url.searchParams.set("callbackUrl", safeCallback(inner + search) ?? "");
    return NextResponse.redirect(url);
  }
  if (decision.type === "forbidden") {
    return NextResponse.rewrite(new URL(`/${locale}/403`, req.url), { status: 403 });
  }
  return intl(req);
});

export const config = { matcher: ["/((?!api|_next|_vercel|.*\\..*).*)"] };
