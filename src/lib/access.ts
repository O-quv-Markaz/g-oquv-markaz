export type Role = "STUDENT" | "TEACHER" | "ADMIN";

export function homeForRole(role: Role): string {
  return role === "STUDENT" ? "/dashboard" : "/admin";
}

export type AccessDecision =
  | { type: "allow" }
  | { type: "redirect"; to: string }
  | { type: "forbidden" };

const AUTH_PAGES = ["/login", "/register"];

/**
 * Pure access rules. `pathname` has the locale prefix stripped.
 *  public:  everything else      student: /dashboard /profile /onboarding
 *  admin:   /admin (ADMIN + TEACHER)
 */
export function decideAccess(pathname: string, role: Role | null): AccessDecision {
  const p = pathname.replace(/\/+$/, "") || "/";
  const is = (base: string) => p === base || p.startsWith(base + "/");

  if (AUTH_PAGES.some(is)) {
    return role ? { type: "redirect", to: homeForRole(role) } : { type: "allow" };
  }
  if (is("/set-password")) return role ? { type: "allow" } : { type: "redirect", to: "/login" };
  const studentArea = ["/dashboard", "/profile", "/onboarding", "/schedule"].some(is);
  const adminArea = is("/admin");
  if (!studentArea && !adminArea) return { type: "allow" };

  if (!role) return { type: "redirect", to: "/login" };
  if (studentArea) return role === "STUDENT" ? { type: "allow" } : { type: "forbidden" };
  return role === "ADMIN" || role === "TEACHER" ? { type: "allow" } : { type: "forbidden" };
}

/** Only allow same-site relative callback URLs (prevents open redirects). */
export function safeCallback(url: string | null | undefined): string | null {
  if (!url || !url.startsWith("/") || url.startsWith("//") || url.includes("\\")) return null;
  return url;
}
