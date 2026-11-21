/* Step 5 / A2: onboarding finish screen layout at many widths (registers a throwaway student). */
const { chromium } = require("playwright");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const BASE = process.env.BASE || "http://localhost:3000";
const OUT = path.resolve(process.env.OUT || path.join(os.tmpdir(), "s5"));
fs.mkdirSync(OUT, { recursive: true });
const PASSWORD = process.env.E2E_PASSWORD || ("Tt" + Math.random().toString(36).slice(2, 8) + "!9xQ");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL:", m); } };
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1240, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/en/register`, { waitUntil: "networkidle" });
  await page.fill("#fullName", "Layout Tester");
  await page.fill("#phone", "9" + String(Math.floor(Math.random() * 1e8)).padStart(8, "0"));
  const pw = page.locator('input[autocomplete="new-password"]');
  await pw.nth(0).fill(PASSWORD); await pw.nth(1).fill(PASSWORD);
  await page.fill("#dob", "2005-03-14");
  await page.click('button[type="submit"]');
  await page.waitForURL("**/en/onboarding", { timeout: 20000 });
  await page.waitForLoadState("networkidle"); await page.waitForTimeout(1500);
  for (let i = 0; i < 11; i++) {
    if (i === 10) { await page.getByRole("button", { name: "Skip" }).click(); break; }
    await page.keyboard.press("1"); await page.waitForTimeout(250); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
  }
  await page.getByText(/You're all set/).waitFor({ timeout: 15000 });
  await page.waitForTimeout(2500);
  for (const w of [360, 480, 700, 768, 900, 1024, 1100, 1180, 1240, 1300, 1440, 1920]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.waitForTimeout(500);
    const m = await page.evaluate(() => {
      const svg = [...document.querySelectorAll("svg")].find((s) => s.closest("[class*='md:h-']") || s.parentElement?.className?.includes?.("md:h-")) ;
      const mascot = document.querySelector("svg[class*='md:h-'], [class*='md:h-[220px]']");
      const r = (mascot || svg)?.getBoundingClientRect();
      return { l: r?.left, rt: r?.right, w: innerWidth, sx: document.documentElement.scrollWidth - innerWidth };
    });
    ok(m.l >= 0 && m.rt <= m.w && m.sx <= 0, `${w}: mascot ${JSON.stringify(m)}`);
    await page.screenshot({ path: `${OUT}/onboarding-finish-${w}.png` });
  }
  await browser.close();
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
