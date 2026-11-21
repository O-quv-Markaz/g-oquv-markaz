/* Screenshot + sanity matrix for the Step 3 pages: 4 widths x 2 themes x 3 languages x 3 roles.
 * Uses demo data only (run `pnpm db:seed:demo` first). Checks every page for horizontal overflow,
 * console errors and missing translations, and saves a full-page screenshot of each.
 *   LOCALES=en,uz,ru E2E_ADMIN_PHONE=... E2E_ADMIN_PASSWORD=... DEMO_SEED_PASSWORD=... SHOTS=./e2e-shots node scripts/e2e-step3-matrix.cjs
 * Run one process per language to parallelise. Credentials come from env only. */
const { chromium } = require("playwright");
const { PrismaClient } = require("@prisma/client");
const path = require("node:path");
const fs = require("node:fs");

const BASE = process.env.BASE_URL || "http://localhost:3000";
const SHOTS = path.resolve(process.env.SHOTS || "./e2e-shots");
const LOCALES = (process.env.LOCALES || "en,uz,ru").split(",");
const WIDTHS = (process.env.WIDTHS || "360,768,1024,1440").split(",").map(Number);
const THEMES = (process.env.THEMES || "light,dark").split(",");
const prisma = new PrismaClient();
fs.mkdirSync(SHOTS, { recursive: true });
const problems = [];
let pages = 0;

async function login(browser, phone, password, urlRe) {
  const c = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await c.newPage();
  await p.goto(`${BASE}/en/login`, { waitUntil: "networkidle" });
  await p.fill("#identifier", phone); await p.fill("input[name=password]", password); await p.click("button[type=submit]");
  await p.waitForURL(urlRe, { timeout: 30000 });
  const st = await c.storageState(); await c.close(); return st;
}

(async () => {
  const demoPw = process.env.DEMO_SEED_PASSWORD;
  const browser = await chromium.launch();
  const dilnoza = await prisma.user.findFirst({ where: { email: "teacher1@demo.invalid" } });
  const pwUser = await prisma.user.findFirst({ where: { email: "teacher4@demo.invalid" } });
  const group = await prisma.group.findFirst({ where: { name: "IELTS 6.5" } });
  const student = await prisma.enrollment.findFirst({ where: { status: "ACTIVE", group: { name: "Elementary A2" } }, include: { student: true } });
  await prisma.user.update({ where: { id: student.student.id }, data: { onboardingCompletedAt: new Date() } });
  await prisma.user.update({ where: { id: pwUser.id }, data: { mustChangePassword: true } });

  const states = {
    admin: await login(browser, process.env.E2E_ADMIN_PHONE, process.env.E2E_ADMIN_PASSWORD, /\/en\/admin/),
    teacher: await login(browser, dilnoza.phone, demoPw, /\/en\/admin/),
    student: await login(browser, student.student.phone, demoPw, /\/en\/(dashboard|onboarding)/),
    pw: await login(browser, pwUser.phone, demoPw, /\/en\/set-password/),
  };
  const spec = {
    admin: [["dashboard", "/admin"], ["teachers", "/admin/teachers"], ["teacher", `/admin/teachers/${dilnoza.id}`], ["students", "/admin/students"], ["student", `/admin/students/${student.student.id}`], ["groups", "/admin/groups"], ["group-new", "/admin/groups/new"], ["group", `/admin/groups/${group.id}`], ["group-edit", `/admin/groups/${group.id}/edit`], ["schedule", "/admin/schedule"]],
    teacher: [["dashboard", "/admin"], ["students", "/admin/students"], ["groups", "/admin/groups"], ["schedule", "/admin/schedule"], ["403", "/admin/teachers"]],
    student: [["dashboard", "/dashboard"], ["schedule", "/schedule"]],
    pw: [["set-password", "/set-password"]],
  };
  const IGNORE = /status of (401|403|404|413|415)/;

  for (const loc of LOCALES) for (const theme of THEMES) for (const w of WIDTHS) for (const role of Object.keys(spec)) {
    const c = await browser.newContext({ viewport: { width: w, height: 800 }, storageState: states[role] });
    await c.addInitScript((t) => localStorage.setItem("theme", t), theme);
    const p = await c.newPage(); const tag = `${loc}-${theme}-${w}-${role}`;
    p.on("console", (m) => { if (m.type() === "error" && !IGNORE.test(m.text())) problems.push(`console[${tag}] ${m.text().slice(0, 200)}`); });
    p.on("pageerror", (e) => problems.push(`pageerror[${tag}] ${e.message.slice(0, 200)}`));
    for (const [name, url] of spec[role]) {
      await p.goto(`${BASE}/${loc}${url}`, { waitUntil: "networkidle" });
      await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 40)); } window.scrollTo(0, 0); });
      await p.waitForTimeout(500);
      const o = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (o > 1) problems.push(`horizontal overflow ${o}px at ${tag}/${name}`);
      if (await p.evaluate(() => /MISSING_MESSAGE|Application error|Unhandled Runtime/.test(document.body.innerText))) problems.push(`error text at ${tag}/${name}`);
      await p.screenshot({ path: path.join(SHOTS, `m-${tag}-${name}.png`), fullPage: true });
      pages++;
    }
    await c.close();
  }
  await prisma.user.update({ where: { id: pwUser.id }, data: { mustChangePassword: false } });
  await prisma.$disconnect(); await browser.close();
  console.log(`${LOCALES.join(",")}: ${pages} pages captured`);
  if (problems.length) { console.log("PROBLEMS:"); [...new Set(problems)].forEach((x) => console.log(" -", x)); process.exit(1); }
})().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(2); });
