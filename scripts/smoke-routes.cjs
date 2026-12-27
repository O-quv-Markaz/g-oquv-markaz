#!/usr/bin/env node
/**
 * Smoke test: requests every page route in en / uz / ru as anonymous, student, teacher and admin and reports every 5xx
 * and every response that is not what the role should get (200, a redirect to login / the role's home, or the friendly 403).
 * The expectations are written here on purpose, independent of src/lib/access.ts, so a regression in either shows up.
 *
 *   pnpm smoke      (server on BASE, default http://localhost:3000; demo data seeded: pnpm db:seed:demo)
 * Needs: E2E_ADMIN_PHONE, E2E_ADMIN_PASSWORD, DEMO_SEED_PASSWORD. Optional: BASE, E2E_STUDENT_PHONE, E2E_TEACHER_PHONE.
 */
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { analyse } = require("./check-routes.cjs");

const root = path.join(__dirname, "..");
try { process.loadEnvFile(path.join(root, ".env")); } catch { /* .env is optional here */ }
const BASE = process.env.BASE || "http://localhost:3000";
const LOCALES = ["en", "uz", "ru"];
const USERS = {
  student: { phone: process.env.E2E_STUDENT_PHONE || "+998777100000", pw: process.env.DEMO_SEED_PASSWORD },
  teacher: { phone: process.env.E2E_TEACHER_PHONE || "+998777000001", pw: process.env.DEMO_SEED_PASSWORD },
  parent: { phone: process.env.E2E_PARENT_PHONE || "+998777900001", pw: process.env.DEMO_SEED_PASSWORD },
  admin: { phone: process.env.E2E_ADMIN_PHONE, pw: process.env.E2E_ADMIN_PASSWORD },
};
for (const [r, u] of Object.entries(USERS)) if (!u.phone || !u.pw) { console.error(`smoke: missing credentials for ${r} (see the header of this script)`); process.exit(2); }

const HOME = { student: "/dashboard", teacher: "/admin", admin: "/admin", parent: "/parent" };
const STUDENT_AREA = ["/dashboard", "/profile", "/schedule", "/scan", "/attendance", "/payments", "/learn", "/library", "/progress", "/leaderboard", "/practice", "/notifications", "/challenges", "/announcements", "/picture-story", "/homework"];
const is = (p, base) => p === base || p.startsWith(base + "/");

/** What should `role` (null = anonymous) get for the locale-less path p?  200 | 403 | "redirect:<to>" | "any" (2xx/3xx, never 5xx) */
function expected(role, p) {
  if (is(p, "/login") || is(p, "/register")) return role ? `redirect:${HOME[role]}` : 200;
  if (is(p, "/print/accounting")) return role === "teacher" ? 404 : role ? "any" : "redirect:/login"; // admin-only print view: a teacher gets a 404 (a student is sent home by requireUser)
  if (is(p, "/set-password") || is(p, "/attend") || is(p, "/print") || is(p, "/verify-phone")) return role ? "any" : "redirect:/login";
  if (is(p, "/onboarding")) return role ? (role === "student" ? "any" : 403) : "redirect:/login"; // students with a finished survey are sent on
  const studentArea = STUDENT_AREA.some((b) => is(p, b));
  const adminArea = is(p, "/admin") || is(p, "/qr-display");
  const parentArea = is(p, "/parent");
  if (!studentArea && !adminArea && !parentArea) return p === "/403" ? "any" : 200;
  if (!role) return "redirect:/login";
  if (parentArea) return role === "parent" ? (p.endsWith("/homework/none") ? 404 : 200) : 403; // an unknown task id is a 404
  if (studentArea) return role === "student" ? 200 : p === "/dashboard" ? `redirect:${HOME[role]}` : 403;
  return role === "student" || role === "parent" ? 403 : 200;
}

async function ids() {
  const { PrismaClient } = require("@prisma/client");
  const db = new PrismaClient();
  try {
    const link = await db.parentStudent.findFirst({ where: { status: "ACTIVE", parent: { phone: process.env.E2E_PARENT_PHONE || "+998777900001" } }, select: { studentId: true } });
    const [g, s, t, m, c] = await Promise.all([db.group.findFirst({ select: { id: true } }), db.user.findFirst({ where: { role: "STUDENT" }, select: { id: true } }), db.user.findFirst({ where: { role: "TEACHER" }, select: { id: true } }), db.material.findFirst({ select: { id: true } }), db.lesson.findFirst({ select: { id: true, unit: { select: { courseId: true } } } })]);
    return { child: link?.studentId ?? "none", group: g?.id ?? "none", student: s?.id ?? "none", teacher: t?.id ?? "none", material: m?.id ?? null, course: c?.unit.courseId ?? null, lesson: c?.id ?? null };
  } finally { await db.$disconnect(); }
}

(async () => {
  const known = await ids();
  const pages = analyse(path.join(root, "src", "app")).pages
    .filter((x) => x.kind === "page" && x.url.startsWith("/[locale]"))
    .map((x) => x.url.replace("/[locale]", ""));  // "" is the locale root (/en, not /en/)
  const fill = (p) => p
    .replace("/parent/[childId]/homework/[id]", "/parent/[childId]/homework/none").replace("/parent/[childId]", `/parent/${known.child}`)
    .replace("/admin/groups/[id]", `/admin/groups/${known.group}`).replace("/admin/students/[id]", `/admin/students/${known.student}`)
    .replace("/admin/teachers/[id]", `/admin/teachers/${known.teacher}`)
    .replace("/admin/materials/[id]", `/admin/materials/${known.material}`).replace("/library/[id]", `/library/${known.material}`)
    .replace("/admin/courses/[id]/lessons/[lessonId]", `/admin/courses/${known.course}/lessons/${known.lesson}`).replace("/admin/courses/[id]", `/admin/courses/${known.course}`)
    .replace("/learn/[courseId]/[lessonId]", `/learn/${known.course}/${known.lesson}`).replace("/learn/[courseId]", `/learn/${known.course}`);
  // routes that need a course / lesson / material only run when the database has one (the Step 6 e2e script covers them with its own data)
  const targets = pages.filter((p) => !p.includes("[...")).map(fill).filter((p) => !/\[|\/null(\/|$)/.test(p)).concat(["/this-page-does-not-exist"]);

  const browser = await chromium.launch();
  const ctxs = { anonymous: await browser.newContext() };
  for (const [role, u] of Object.entries(USERS)) {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(`${BASE}/en/login`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    await page.fill("#identifier", u.phone); await page.fill("input[name=password]", u.pw); await page.click("button[type=submit]");
    await page.waitForURL((x) => !x.pathname.endsWith("/login"), { timeout: 180000 });
    await page.close();
    ctxs[role] = ctx;
  }

  const problems = [], five = [];
  let n = 0;
  for (const role of ["anonymous", "student", "teacher", "parent", "admin"]) {
    for (const locale of LOCALES) {
      for (const p of targets) {
        const url = `${BASE}/${locale}${p}`;
        const res = await ctxs[role].request.get(url, { maxRedirects: 0, timeout: 180000 });
        const status = res.status(), loc = res.headers()["location"] || "";
        n++;
        if (status >= 500) { five.push(`${role} ${locale} ${p} -> ${status}`); continue; }
        if (p === "/this-page-does-not-exist") { if (status !== 404) problems.push(`${role} ${locale} ${p} -> ${status}, expected 404`); continue; }
        const exp = expected(role === "anonymous" ? null : role, p);
        const isRedirect = status >= 300 && status < 400;
        let ok;
        if (exp === "any") ok = status < 400 || status === 403;
        else if (typeof exp === "number") ok = status === exp;
        else { const to = exp.slice("redirect:".length); ok = isRedirect && new URL(loc, BASE).pathname === `/${locale}${to}`; }
        if (!ok) problems.push(`${role} ${locale} ${p} -> ${status}${loc ? " " + loc : ""}, expected ${exp}`);
      }
    }
  }
  // the explicit requirement: /en/dashboard
  const d = async (role) => ctxs[role].request.get(`${BASE}/en/dashboard`, { maxRedirects: 0 });
  const ds = await d("student");
  if (ds.status() !== 200) problems.push(`student GET /en/dashboard -> ${ds.status()}, expected 200`);
  await browser.close();

  console.log(`smoke: ${n} requests (${targets.length} routes x ${LOCALES.length} locales x 5 roles)`);
  if (five.length) { console.log(`\n5xx RESPONSES (${five.length}):`); five.forEach((l) => console.log("  " + l)); }
  if (problems.length) { console.log(`\nUNEXPECTED (${problems.length}):`); problems.slice(0, 60).forEach((l) => console.log("  " + l)); }
  if (!five.length && !problems.length) console.log("smoke: OK, no 5xx and every response is what the role should get");
  process.exit(five.length || problems.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
