/**
 * Full-site matrix: every main page of every role x EN/UZ/RU x light/dark x 360/768/1024/1440 px.
 * Per page it records console errors, React hydration warnings, page errors, failed requests and 4xx/5xx responses, horizontal
 * overflow (document and the app-shell scroller) and raw translation keys, and takes a viewport screenshot.
 *   BASE=http://localhost:3000 SHOTS=... node scripts/e2e-full-matrix.cjs   (run against `pnpm build && pnpm start`)
 * Needs E2E_ADMIN_PHONE, E2E_ADMIN_PASSWORD, DEMO_SEED_PASSWORD (demo data). Optional: LOCALES=en,uz,ru THEMES=light,dark WIDTHS=360,768,1024,1440
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");
try { process.loadEnvFile(path.join(__dirname, "..", ".env")); } catch { /* optional */ }
const { PrismaClient } = require("@prisma/client");

const BASE = process.env.BASE || "http://localhost:3000";
const SHOTS = path.resolve(process.env.SHOTS || path.join(os.tmpdir(), "matrix"));
const LOCALES = (process.env.LOCALES || "en,uz,ru").split(",");
const THEMES = (process.env.THEMES || "light,dark").split(",");
const WIDTHS = (process.env.WIDTHS || "360,768,1024,1440").split(",").map(Number);
fs.mkdirSync(SHOTS, { recursive: true });
const PW = process.env.DEMO_SEED_PASSWORD;
const USERS = { student: ["+998777100000", PW], teacher: ["+998777000001", PW], admin: [process.env.E2E_ADMIN_PHONE, process.env.E2E_ADMIN_PASSWORD] };

(async () => {
  const db = new PrismaClient();
  const [g, s] = await Promise.all([db.group.findFirst({ where: { status: "ACTIVE", teacher: { phone: "+998777000001" } }, select: { id: true } }), db.user.findFirst({ where: { role: "STUDENT", enrollments: { some: { group: { teacher: { phone: "+998777000001" } } } } }, select: { id: true } })]);
  await db.$disconnect();
  const PAGES = {
    public: ["", "/login", "/register"],
    student: ["/dashboard", "/schedule", "/scan", "/attendance", "/payments", "/profile"],
    teacher: ["/admin", "/admin/students", "/admin/groups", "/admin/schedule", "/admin/attendance", "/admin/payments", "/admin/debtors", "/admin/profile", `/admin/groups/${g.id}`, `/admin/groups/${g.id}?tab=payments`, `/admin/students/${s.id}?tab=payments`],
    admin: ["/admin", "/admin/teachers", "/admin/students", "/admin/groups", "/admin/schedule", "/admin/attendance", "/admin/attendance/qr", "/admin/payments", "/admin/debtors", "/admin/settings", "/admin/profile", `/admin/groups/${g.id}?tab=payments`, `/admin/students/${s.id}?tab=payments`, "/qr-display"],
  };
  const browser = await chromium.launch();
  // one login per role, reused through storageState (the login endpoint is rate limited on purpose)
  const states = {};
  for (const [role, [phone, pw]] of Object.entries(USERS)) {
    const c = await browser.newContext(); const p = await c.newPage();
    await p.goto(`${BASE}/en/login`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
    await p.fill("#identifier", phone); await p.fill("input[name=password]", pw); await p.click("button[type=submit]");
    await p.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 120000 });
    states[role] = await c.storageState(); await c.close();
  }

  const problems = []; let pages = 0, shots = 0;
  const flag = (tag, msg) => problems.push(`${tag}: ${msg}`);
  for (const locale of LOCALES) for (const theme of THEMES) for (const width of WIDTHS) {
    for (const [role, list] of Object.entries(PAGES)) {
      const ctx = await browser.newContext({ viewport: { width, height: 900 }, ...(role === "public" ? {} : { storageState: states[role] }) });
      await ctx.addInitScript((t) => localStorage.setItem("theme", t), theme);
      const page = await ctx.newPage();
      let bucket = [];
      page.on("pageerror", (e) => bucket.push(`pageerror ${e.message.slice(0, 160)}`));
      page.on("console", (m) => {
        const t = m.text();
        if (m.type() === "error" || (m.type() === "warning" && /hydrat|did not match|Warning:|deprecated/i.test(t))) bucket.push(`console.${m.type()} ${t.slice(0, 180)}`);
      });
      page.on("requestfailed", (r) => { if (!/ERR_ABORTED/.test(r.failure()?.errorText ?? "")) bucket.push(`requestfailed ${r.url().slice(0, 100)}`); });
      page.on("response", (r) => { if (r.status() >= 400 && !/\/api\/auth\/session/.test(r.url())) bucket.push(`http ${r.status()} ${r.url().slice(0, 100)}`); });
      for (const p of list) {
        bucket = [];
        const tag = `${role} ${locale} ${theme} ${width} ${p || "/"}`;
        const res = await page.goto(`${BASE}/${locale}${p}`, { waitUntil: "networkidle", timeout: 120000 }).catch((e) => (flag(tag, `navigation failed: ${e.message.slice(0, 80)}`), null));
        if (!res) continue;
        pages++;
        await page.waitForTimeout(450);
        if (res.status() >= 400 && !(res.status() === 403 && false)) flag(tag, `status ${res.status()}`);
        const m = await page.evaluate(() => {
          const sc = document.querySelector("[data-scroll-root]");
          return { x: document.documentElement.scrollWidth - innerWidth, sx: sc ? sc.scrollWidth - sc.clientWidth : 0, txt: document.body.innerText };
        });
        if (m.x > 0 || m.sx > 0) flag(tag, `horizontal overflow ${m.x}/${m.sx}`);
        if (/\b(pay|billing|admin|att|my|nav|landing|common|dashboard|validation)\.[a-zA-Z]+\.[a-zA-Z]+/.test(m.txt) || /\{[a-z]+\}|\{\{/.test(m.txt)) flag(tag, "raw translation key or unreplaced placeholder");
        for (const b of bucket) flag(tag, b);
        // keep a screenshot of every page at the two extreme widths, and of the payment pages at all widths
        if (width === 360 || width === 1440 || /payments|debtors/.test(p)) {
          const f = path.join(SHOTS, `${role}-${locale}-${theme}-${width}-${(p || "home").replace(/[^a-z0-9]+/gi, "_").slice(0, 40)}.png`);
          await page.screenshot({ path: f }); shots++;
        }
      }
      await ctx.close();
    }
    console.log(`done ${locale} ${theme} ${width}px  (pages so far ${pages}, problems ${problems.length})`);
  }
  await browser.close();
  console.log(`\nmatrix: ${pages} page loads, ${shots} screenshots, ${problems.length} problems`);
  const uniq = [...new Set(problems)];
  uniq.slice(0, 80).forEach((x) => console.log(" - " + x));
  fs.writeFileSync(path.join(SHOTS, "matrix-result.json"), JSON.stringify({ pages, shots, problems: uniq }, null, 2));
  process.exit(problems.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
