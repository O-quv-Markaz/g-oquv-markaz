import { describe, expect, it } from "vitest";
import { decideAccess, homeForRole, safeCallback } from "./access";

describe("homeForRole", () => {
  it("sends students to the dashboard and staff to admin", () => {
    expect(homeForRole("STUDENT")).toBe("/dashboard");
    expect(homeForRole("ADMIN")).toBe("/admin");
    expect(homeForRole("TEACHER")).toBe("/admin");
    expect(homeForRole("PARENT")).toBe("/parent");
  });
});

describe("parent area", () => {
  it("is for parents only, and a parent can open nothing else", () => {
    expect(decideAccess("/parent", "PARENT")).toEqual({ type: "allow" });
    expect(decideAccess("/parent/abc/homework/x", "PARENT")).toEqual({ type: "allow" });
    expect(decideAccess("/parent", null)).toEqual({ type: "redirect", to: "/login" });
    for (const r of ["STUDENT", "TEACHER", "ADMIN"] as const) expect(decideAccess("/parent/abc", r)).toEqual({ type: "forbidden" });
    for (const p of ["/homework", "/payments", "/attendance", "/admin", "/admin/students", "/learn"]) expect(decideAccess(p, "PARENT")).toEqual({ type: "forbidden" });
    expect(decideAccess("/dashboard", "PARENT")).toEqual({ type: "redirect", to: "/parent" });
    expect(decideAccess("/login", "PARENT")).toEqual({ type: "redirect", to: "/parent" });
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
      expect(decideAccess("/dashboard", r)).toEqual({ type: "redirect", to: "/admin" }); // the student home sends staff to theirs
      expect(decideAccess("/dashboard/", r)).toEqual({ type: "redirect", to: "/admin" });
      expect(decideAccess("/profile", r)).toEqual({ type: "forbidden" });
      expect(decideAccess("/scan", r)).toEqual({ type: "forbidden" });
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

describe("Step 4 routes", () => {
  it("/attend needs a login but is open to every role (the page explains it to staff)", () => {
    expect(decideAccess("/attend", null)).toEqual({ type: "redirect", to: "/login" });
    for (const r of ["STUDENT", "TEACHER", "ADMIN"] as const) expect(decideAccess("/attend", r)).toEqual({ type: "allow" });
  });
  it("scanner and my-attendance pages are student-only", () => {
    for (const p of ["/scan", "/attendance"]) {
      expect(decideAccess(p, null)).toEqual({ type: "redirect", to: "/login" });
      expect(decideAccess(p, "STUDENT")).toEqual({ type: "allow" });
      expect(decideAccess(p, "TEACHER")).toEqual({ type: "forbidden" });
      expect(decideAccess(p, "ADMIN")).toEqual({ type: "forbidden" });
    }
  });
  it("the QR display page is staff-only", () => {
    expect(decideAccess("/qr-display", null)).toEqual({ type: "redirect", to: "/login" });
    expect(decideAccess("/qr-display", "STUDENT")).toEqual({ type: "forbidden" });
    expect(decideAccess("/qr-display", "TEACHER")).toEqual({ type: "allow" });
    expect(decideAccess("/qr-display", "ADMIN")).toEqual({ type: "allow" });
  });
  it("prefixes do not collide (/attend vs /attendance)", () => {
    expect(decideAccess("/attendance", "TEACHER")).toEqual({ type: "forbidden" });
    expect(decideAccess("/attend", "TEACHER")).toEqual({ type: "allow" });
  });
});

describe("safeCallback", () => {
  it("only allows same-site relative paths", () => {
    expect(safeCallback("/dashboard")).toBe("/dashboard");
    expect(safeCallback("/attend?k=s1.AbC_-xyz")).toBe("/attend?k=s1.AbC_-xyz");
    expect(safeCallback("//evil.com")).toBeNull();
    expect(safeCallback("https://evil.com")).toBeNull();
    expect(safeCallback("/\\evil.com")).toBeNull();
    expect(safeCallback(null)).toBeNull();
  });
  it("print pages (reports, receipts) need a login; the page itself checks the role", () => {
    expect(decideAccess("/print/receipt/abc", null)).toMatchObject({ type: "redirect" });
    for (const role of ["STUDENT", "TEACHER", "ADMIN"] as const) expect(decideAccess("/print/receipt/abc", role)).toEqual({ type: "allow" });
  });
});
