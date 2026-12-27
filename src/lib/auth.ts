import bcrypt from "bcryptjs";
import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { authConfig } from "./auth.config";
import { db } from "./db";
import { clientIp, rateLimit } from "./rate-limit";
import { loginSchema } from "./validation";

export class RateLimited extends CredentialsSignin {
  code = "rate_limited";
}

// Used to keep timing equal when the account does not exist (no user enumeration).
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 12);

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: { identifier: {}, password: {}, remember: {} },
      async authorize(credentials, request) {
        const parsed = loginSchema.safeParse({
          identifier: credentials?.identifier,
          password: credentials?.password,
          remember: credentials?.remember === "true" || credentials?.remember === "on",
        });
        if (!parsed.success) return null;
        const { identifier, password, remember } = parsed.data;

        const ip = clientIp(request.headers);
        const byIp = rateLimit(`login:ip:${ip}`, 30, 10 * 60_000);
        const byId = rateLimit(`login:id:${identifier.value}`, 8, 10 * 60_000);
        if (!byIp.ok || !byId.ok) throw new RateLimited();

        const user = await db.user.findUnique({
          where: identifier.kind === "email" ? { email: identifier.value } : { phone: identifier.value },
        });
        const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
        // deactivated / archived accounts cannot log in (same generic failure as a wrong password)
        if (!user || !ok || user.status !== "ACTIVE") return null;

        await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
        return {
          id: user.id,
          name: user.fullName,
          role: user.role as "STUDENT" | "TEACHER" | "ADMIN" | "PARENT",
          remember,
          locale: user.preferredLocale,
          theme: user.preferredTheme,
        };
      },
    }),
  ],
});
