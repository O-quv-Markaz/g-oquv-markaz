/**
 * Measures the FIRST request time of the main routes against a freshly started dev server (so each one includes its compile).
 * Usage: start `pnpm dev` (or `pnpm dev:webpack`) on an empty .next, then
 *   node scripts/measure-dev-compile.cjs      (needs E2E_ADMIN_PHONE/E2E_ADMIN_PASSWORD and DEMO_SEED_PASSWORD from the demo seed)
 */
const { chromium } = require("playwright");
const BASE = process.env.BASE || "http://localhost:3000";
const STUDENT = process.env.E2E_STUDENT_PHONE || "+998777100000";
async function login(page, phone, pw) {
  await page.goto(`${BASE}/en/login`, { waitUntil: "networkidle" }); await page.waitForTimeout(1500); // let the form hydrate
  await page.fill("#identifier", phone); await page.fill("input[name=password]", pw);
  const t = Date.now(); await page.click("button[type=submit]");
  await page.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 180000 });
  return Date.now() - t;
}
(async () => {
  const browser = await chromium.launch();
  const rows = [];
  const hit = async (page, label, url) => { const t = Date.now(); const r = await page.goto(`${BASE}${url}`, { waitUntil: "load", timeout: 180000 }); rows.push([label, r.status(), Date.now() - t]); };
  const anon = await (await browser.newContext()).newPage();
  await hit(anon, "landing /en (first request ever)", "/en");
  await hit(anon, "login page", "/en/login");
  const s = await (await browser.newContext()).newPage();
  rows.push(["student login submit (action + redirect)", 200, await login(s, STUDENT, process.env.DEMO_SEED_PASSWORD)]);
  await hit(s, "/en/dashboard (student)", "/en/dashboard");
  await hit(s, "/en/scan (QR scanner)", "/en/scan");
  await hit(s, "/en/profile (cropper)", "/en/profile");
  const a = await (await browser.newContext()).newPage();
  rows.push(["admin login submit", 200, await login(a, process.env.E2E_ADMIN_PHONE, process.env.E2E_ADMIN_PASSWORD)]);
  await hit(a, "/en/admin", "/en/admin");
  await hit(a, "/en/admin/students", "/en/admin/students");
  await hit(a, "/en/admin/attendance", "/en/admin/attendance");
  await browser.close();
  let total = 0;
  for (const [l, st, ms] of rows) { total += ms; console.log(`${String(ms).padStart(6)} ms  ${String(st).padEnd(4)} ${l}`); }
  console.log(`${String(total).padStart(6)} ms  TOTAL`);
})();
