import { describe, expect, it } from "vitest";
import { decideAccess, homeForRole, safeCallback } from "./access";

describe("homeForRole", () => {
  it("sends students to the dashboard and staff to admin", () => {
    expect(homeForRole("STUDENT")).toBe("/dashboard");
    expect(homeForRole("ADMIN")).toBe("/admin");
    expect(homeForRole("TEACHER")).toBe("/admin");
  });
});

describe("decideAccess", () => {
  it("lets everyone open public pages", () => {
    for (const p of ["/", "/login", "/register", "/403"]) {
      if (p === "/login" || p === "/register") continue;
      expect(decideAccess(p, null)).toEqual({ type: "allow" });
      expect(decideAccess(p, "STUDENT")).toEqual({ type: "allow" });
    }
  });
  it("sends anonymous visitors of protected areas to login", () => {
    for (const p of ["/dashboard", "/profile", "/onboarding", "/admin", "/admin/profile"]) {
      expect(decideAccess(p, null)).toEqual({ type: "redirect", to: "/login" });
    }
  });
  it("redirects logged-in users away from login/register by role", () => {
    expect(decideAccess("/login", "STUDENT")).toEqual({ type: "redirect", to: "/dashboard" });
    expect(decideAccess("/register", "ADMIN")).toEqual({ type: "redirect", to: "/admin" });
    expect(decideAccess("/login", "TEACHER")).toEqual({ type: "redirect", to: "/admin" });
    expect(decideAccess("/login", null)).toEqual({ type: "allow" });
  });
  it("allows students only in the student area", () => {
    for (const p of ["/dashboard", "/profile", "/onboarding"]) expect(decideAccess(p, "STUDENT")).toEqual({ type: "allow" });
    expect(decideAccess("/admin", "STUDENT")).toEqual({ type: "forbidden" });
    expect(decideAccess("/admin/profile", "STUDENT")).toEqual({ type: "forbidden" });
  });
  it("allows admin and teacher only in /admin", () => {
    for (const r of ["ADMIN", "TEACHER"] as const) {
      expect(decideAccess("/admin", r)).toEqual({ type: "allow" });
      expect(decideAccess("/admin/profile", r)).toEqual({ type: "allow" });
      expect(decideAccess("/dashboard", r)).toEqual({ type: "forbidden" });
      expect(decideAccess("/profile", r)).toEqual({ type: "forbidden" });
    }
  });
  it("does not confuse prefixes (/administrator is public)", () => {
    expect(decideAccess("/administrator", "STUDENT")).toEqual({ type: "allow" });
    expect(decideAccess("/dashboards", null)).toEqual({ type: "allow" });
  });
  it("ignores trailing slashes", () => {
    expect(decideAccess("/admin/", "STUDENT")).toEqual({ type: "forbidden" });
  });
});

describe("set-password page", () => {
  it("needs a login but is open to every role", () => {
    expect(decideAccess("/set-password", null)).toEqual({ type: "redirect", to: "/login" });
    for (const r of ["STUDENT", "TEACHER", "ADMIN"] as const) expect(decideAccess("/set-password", r)).toEqual({ type: "allow" });
  });
});

describe("safeCallback", () => {
  it("only allows same-site relative paths", () => {
    expect(safeCallback("/dashboard")).toBe("/dashboard");
    expect(safeCallback("//evil.com")).toBeNull();
    expect(safeCallback("https://evil.com")).toBeNull();
    expect(safeCallback("/\\evil.com")).toBeNull();
    expect(safeCallback(null)).toBeNull();
  });
});
