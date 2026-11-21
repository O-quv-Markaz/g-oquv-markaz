/* Step 5 / A4: app-shell scrolling for the admin, teacher and student shells.
 * E2E_ADMIN_PHONE/E2E_ADMIN_PASSWORD + DEMO_SEED_PASSWORD (demo data seeded). */
const { chromium } = require("playwright");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const BASE = process.env.BASE || "http://localhost:3000";
const OUT = path.resolve(process.env.OUT || path.join(os.tmpdir(), "s5"));
fs.mkdirSync(OUT, { recursive: true });
const PW = process.env.DEMO_SEED_PASSWORD;
const USERS = {
  admin: { phone: process.env.E2E_ADMIN_PHONE, pw: process.env.E2E_ADMIN_PASSWORD, pages: ["/admin", "/admin/students", "/admin/teachers", "/admin/groups", "/admin/schedule", "/admin/attendance", "/admin/settings"] },
  teacher: { phone: "+998777000001", pw: PW, pages: ["/admin", "/admin/schedule", "/admin/attendance"] },
  student: { phone: "+998777100000", pw: PW, pages: ["/dashboard", "/schedule", "/attendance", "/profile"] },
};
const WIDTHS = [360, 768, 1024, 1440, 1920];
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL:", m); } };

(async () => {
  const browser = await chromium.launch();
  for (const [role, u] of Object.entries(USERS)) for (const theme of ["light", "dark"]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme });
    await ctx.addInitScript((t) => localStorage.setItem("theme", t), theme);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && !/favicon/.test(m.text()) && errors.push(m.text()));
    await page.goto(`${BASE}/en/login`, { waitUntil: "networkidle" });
    await page.fill("#identifier", u.phone); await page.fill("input[name=password]", u.pw); await page.click("button[type=submit]");
    await page.waitForURL((x) => !x.pathname.endsWith("/login"), { timeout: 60000 });
    for (const w of WIDTHS) {
      await page.setViewportSize({ width: w, height: 800 });
      for (const route of u.pages) {
        await page.goto(`${BASE}/en${route}`, { waitUntil: "networkidle" });
        await page.waitForTimeout(700);
        const tag = `${role}-${theme}-${w}${route.replace(/\//g, "_")}`;
        const m = await page.evaluate(() => {
          const s = document.querySelector("[data-scroll-root]");
          const aside = document.querySelector("aside");
          return { winScroll: document.documentElement.scrollHeight - innerHeight, docX: document.documentElement.scrollWidth - innerWidth, scX: s.scrollWidth - s.clientWidth, sbW: s.offsetWidth - s.clientWidth, canScroll: s.scrollHeight > s.clientHeight + 5, asideTop: aside && getComputedStyle(aside).display !== "none" ? aside.getBoundingClientRect().top : null };
        });
        ok(m.winScroll <= 0, `${tag}: window scrolls (${m.winScroll})`);
        ok(m.docX <= 0 && m.scX <= 0, `${tag}: horizontal overflow ${JSON.stringify(m)}`);
        ok(m.sbW === 0, `${tag}: visible scrollbar`);
        if (m.canScroll) {
          await page.evaluate(() => document.querySelector("[data-scroll-root]").scrollTo({ top: 400, behavior: "instant" }));
          await page.waitForTimeout(150);
          const m2 = await page.evaluate(() => { const r = document.querySelector("[data-scroll-root]"); const a = document.querySelector("aside"); return { max: r.scrollHeight - r.clientHeight, st: r.scrollTop, asideTop: a && getComputedStyle(a).display !== "none" ? a.getBoundingClientRect().top : null, win: scrollY }; });
          ok(m2.st >= Math.min(100, m2.max - 5) && m2.win === 0 && m2.asideTop === m.asideTop, `${tag}: separate scrolling ${JSON.stringify(m2)} vs ${m.asideTop}`);
          await page.evaluate(() => document.querySelector("[data-scroll-root]").scrollTo({ top: 0, behavior: "instant" }));
        }
        if ([360, 1024, 1440].includes(w) && (route === USERS[role].pages[0] || route.endsWith("attendance") || route.endsWith("schedule") || route.endsWith("students"))) {
          await page.screenshot({ route: `${OUT}/shell-${tag}.png` });
        }
      }
    }
    ok(errors.length === 0, `${role}-${theme}: console errors ${errors.slice(0, 2)}`);
    await ctx.close();
  }
  // page change resets the scroll position of the inner container
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 700 } });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/en/login`, { waitUntil: "networkidle" });
    await page.fill("#identifier", USERS.admin.phone); await page.fill("input[name=password]", USERS.admin.pw); await page.click("button[type=submit]");
    await page.waitForURL((x) => !x.pathname.endsWith("/login"), { timeout: 60000 });
    await page.goto(`${BASE}/en/admin/students`, { waitUntil: "networkidle" }); await page.waitForTimeout(500);
    await page.evaluate(() => document.querySelector("[data-scroll-root]").scrollTo({ top: 300, behavior: "instant" }));
    await page.getByRole("link", { name: "Groups", exact: true }).first().click();
    await page.waitForURL("**/admin/groups"); await page.waitForTimeout(800);
    ok((await page.evaluate(() => document.querySelector("[data-scroll-root]").scrollTop)) === 0, "navigating resets inner scroll");
    // table edge hints: at 768 the students table is wider than its box -> right fade visible
    await page.setViewportSize({ width: 768, height: 800 });
    await page.goto(`${BASE}/en/admin/students`, { waitUntil: "networkidle" }); await page.waitForTimeout(800);
    const fades = await page.locator("span[aria-hidden].bg-gradient-to-l").count();
    ok(fades >= 1, "scroll-fade hints rendered for the students table");
    await ctx.close();
  }
  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
