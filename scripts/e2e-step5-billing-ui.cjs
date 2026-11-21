/* Step 5 / B: admin billing settings form (grace / due-soon days) + validation + persistence. */
const { chromium } = require("playwright");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const BASE = process.env.BASE || "http://localhost:3000";
const OUT = path.resolve(process.env.OUT || path.join(os.tmpdir(), "s5"));
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL:", m); } };
(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await page.goto(`${BASE}/en/login`, { waitUntil: "networkidle" });
  await page.fill("#identifier", process.env.E2E_ADMIN_PHONE); await page.fill("input[name=password]", process.env.E2E_ADMIN_PASSWORD); await page.click("button[type=submit]");
  await page.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 60000 });
  await page.goto(`${BASE}/en/admin/settings`, { waitUntil: "networkidle" }); await page.waitForTimeout(1200);
  const f = page.getByTestId("billing-settings-form");
  ok(await f.isVisible(), "billing form visible");
  ok((await page.locator("#b-grace").inputValue()) === "3" && (await page.locator("#b-soon").inputValue()) === "5", "defaults 3 and 5");
  await page.locator("#b-grace").fill("45"); await f.getByRole("button", { name: "Save billing settings" }).click(); await page.waitForTimeout(1200);
  ok(await f.getByText("Enter a whole number from 0 to 30.").isVisible(), "out-of-range value is rejected with a message");
  await page.locator("#b-grace").fill("7"); await page.locator("#b-soon").fill("2"); await f.getByRole("button", { name: "Save billing settings" }).click(); await page.waitForTimeout(1500);
  await page.reload({ waitUntil: "networkidle" }); await page.waitForTimeout(800);
  ok((await page.locator("#b-grace").inputValue()) === "7" && (await page.locator("#b-soon").inputValue()) === "2", "saved values persist");
  await f.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${OUT}/billing-settings.png` });
  await page.locator("#b-grace").fill("3"); await page.locator("#b-soon").fill("5"); await f.getByRole("button", { name: "Save billing settings" }).click(); await page.waitForTimeout(1200);
  for (const loc of ["uz", "ru"]) { await page.goto(`${BASE}/${loc}/admin/settings`, { waitUntil: "networkidle" }); await page.waitForTimeout(800); ok((await page.getByTestId("billing-settings-form").innerText()).length > 50 && !/billing\./i.test(await page.getByTestId("billing-settings-form").innerText()), `${loc}: translated`); }
  await browser.close();
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
