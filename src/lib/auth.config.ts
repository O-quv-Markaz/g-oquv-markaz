import type { NextAuthConfig } from "next-auth";
import type { Role } from "./access";

const DAY = 24 * 60 * 60;
export const SESSION_SHORT = DAY; // without "remember me"
export const SESSION_LONG = 30 * DAY; // with "remember me"

declare module "next-auth" {
  interface User {
    role?: Role;
    remember?: boolean;
    locale?: string;
    theme?: string;
  }
  interface Session {
    user: { id: string; role: Role; name?: string | null } & Record<string, unknown>;
  }
}
interface AppToken {
  uid?: string;
  role?: Role;
  remember?: boolean;
  loginAt?: number;
}

/** Edge-safe config (no Prisma/bcrypt) shared by middleware and the full auth setup. */
export const authConfig = {
  providers: [],
  session: { strategy: "jwt", maxAge: SESSION_LONG },
  trustHost: true,
  useSecureCookies: process.env.NODE_ENV === "production",
  pages: { signIn: "/en/login" },
  callbacks: {
    jwt({ token: raw, user }) {
      const token = raw as typeof raw & AppToken;
      if (user) {
        token.uid = user.id;
        token.role = user.role;
        token.remember = user.remember ?? false;
        token.loginAt = Math.floor(Date.now() / 1000);
      }
      // sessions without "remember me" end after 24h
      const age = Math.floor(Date.now() / 1000) - (token.loginAt ?? 0);
      if (!token.uid || age > (token.remember ? SESSION_LONG : SESSION_SHORT)) return null;
      return token;
    },
    session({ session, token: raw }) {
      const token = raw as typeof raw & AppToken;
      if (token.uid) {
        session.user.id = token.uid;
        session.user.role = token.role ?? "STUDENT";
        session.user.loginAt = token.loginAt ?? 0;
      }
      return session;
    },
  },
} satisfies NextAuthConfig;
