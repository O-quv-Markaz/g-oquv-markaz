/* Step 5 / A2-A4 landing checks. Needs a server on BASE (default http://localhost:3000). Screenshots → OUT (default: <temp dir>/s5). */
const { chromium } = require("playwright");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const BASE = process.env.BASE || "http://localhost:3000";
const OUT = path.resolve(process.env.OUT || path.join(os.tmpdir(), "s5"));
fs.mkdirSync(OUT, { recursive: true });
const WIDTHS = [360, 768, 1024, 1440, 1920];
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL:", m); } };

/** Expand the app-shell so a full-page screenshot shows everything. */
async function expand(page) {
  await page.addStyleTag({ content: "[data-app-shell]{height:auto!important;overflow:visible!important}[data-scroll-root]{height:auto!important;overflow:visible!important}" });
}

(async () => {
  const browser = await chromium.launch();
  for (const theme of ["light", "dark"]) for (const w of WIDTHS) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, colorScheme: theme, deviceScaleFactor: 1 });
    await ctx.addInitScript((t) => localStorage.setItem("theme", t), theme);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.goto(`${BASE}/en`, { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    const tag = `${theme}-${w}`;
    // no horizontal scroll anywhere
    const m = await page.evaluate(() => {
      const s = document.querySelector("[data-scroll-root]");
      return { docX: document.documentElement.scrollWidth - document.documentElement.clientWidth, scX: s.scrollWidth - s.clientWidth, winScroll: document.documentElement.scrollHeight - innerHeight };
    });
    ok(m.docX <= 0 && m.scX <= 0, `${tag} horizontal overflow ${JSON.stringify(m)}`);
    ok(m.winScroll <= 0, `${tag} window itself scrolls (${m.winScroll}px)`);
    // blobs reach the viewport edges (not clipped by a centred box): hero blob left edge should start left of/at x=0
    const blob = await page.evaluate(() => { const b = document.querySelector("#home .blob").getBoundingClientRect(); return { left: b.left, right: b.right }; });
    ok(blob.left < 0, `${tag} hero blob should extend past the left viewport edge (left=${blob.left})`);
    // scroll through to trigger reveals, then screenshot expanded
    for (let y = 0; y < 6000; y += 500) { await page.evaluate((yy) => document.querySelector("[data-scroll-root]").scrollTo(0, yy), y); await page.waitForTimeout(120); }
    await page.evaluate(() => document.querySelector("[data-scroll-root]").scrollTo(0, 0));
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/landing-${tag}-top.png` });
    await expand(page);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/landing-${tag}-full.png`, fullPage: true });
    ok(errors.length === 0, `${tag} console errors: ${errors.slice(0, 2)}`);
    await ctx.close();
  }

  // ---- sidebar behaviour (desktop + mobile) ----
  for (const w of [360, 1440]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 800 } });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/en`, { waitUntil: "networkidle" });
    const burger = page.getByRole("button", { name: "Open menu" });
    ok((await burger.getAttribute("aria-expanded")) === "false", `${w} burger collapsed`);
    ok((await burger.getAttribute("aria-controls")) === "landing-sidebar", `${w} aria-controls`);
    await burger.click();
    await page.waitForTimeout(700);
    ok(await page.locator("#landing-sidebar").isVisible(), `${w} sidebar visible`);
    ok((await page.locator("[data-scroll-root]").evaluate((e) => getComputedStyle(e).overflowY)) === "hidden", `${w} page scroll locked`);
    ok(await page.locator("[inert]").count() === 1, `${w} main is inert`);
    // focus inside the sidebar, trap
    ok(await page.evaluate(() => !!document.activeElement.closest("#landing-sidebar")), `${w} focus moved into sidebar`);
    for (let i = 0; i < 25; i++) await page.keyboard.press("Tab");
    ok(await page.evaluate(() => !!document.activeElement.closest("#landing-sidebar")), `${w} focus trapped after 25 tabs`);
    for (let i = 0; i < 25; i++) await page.keyboard.press("Shift+Tab");
    ok(await page.evaluate(() => !!document.activeElement.closest("#landing-sidebar")), `${w} focus trapped backwards`);
    // coming soon items disabled w/ badges
    const soon = await page.locator('[data-testid^="soon-"]').count();
    ok(soon === 8, `${w} 8 coming-soon items (${soon})`);
    ok((await page.locator('[data-testid="soon-news"]').getAttribute("aria-disabled")) === "true", `${w} soon item disabled`);
    const badge = await page.locator('[data-testid="soon-news"] span.bg-sun').boundingBox();
    const li = await page.locator('[data-testid="soon-news"]').boundingBox();
    ok(badge && li && badge.y < li.y + 4 && badge.y + badge.height > li.y - 2, `${w} badge sits on the top edge`);
    await page.screenshot({ path: `${OUT}/sidebar-${w}.png` });
    // Esc closes + focus restored
    await page.keyboard.press("Escape");
    await page.waitForTimeout(600);
    ok(!(await page.locator("#landing-sidebar").count()), `${w} Esc closes`);
    ok(await page.evaluate(() => document.activeElement?.getAttribute("aria-label") === "Open menu"), `${w} focus restored to burger`);
    // overlay click closes
    await burger.click(); await page.waitForTimeout(500);
    await page.mouse.click(w - 10, 400); await page.waitForTimeout(600);
    ok(!(await page.locator("#landing-sidebar").count()), `${w} overlay click closes`);
    // X closes
    await burger.click(); await page.waitForTimeout(500);
    await page.getByRole("button", { name: "Close menu" }).click(); await page.waitForTimeout(600);
    ok(!(await page.locator("#landing-sidebar").count()), `${w} X closes`);
    // item click scrolls main container + scroll-spy highlight
    await burger.click(); await page.waitForTimeout(500);
    await page.getByTestId("side-features").click();
    await page.waitForTimeout(1500);
    const top = await page.locator("[data-scroll-root]").evaluate((e) => e.scrollTop);
    ok(top > 400, `${w} features link scrolled the container (${top})`);
    ok(!(await page.locator("#landing-sidebar").count()), `${w} item click closes`);
    await burger.click(); await page.waitForTimeout(600);
    ok((await page.getByTestId("side-features").getAttribute("aria-current")) === "true", `${w} scroll-spy highlights Features`);
    await page.keyboard.press("Escape"); await page.waitForTimeout(500);
    ok(await page.evaluate(() => window.scrollY === 0), `${w} window did not scroll`);
    // back to top button
    await page.evaluate(() => document.querySelector("[data-scroll-root]").scrollTo(0, 3000)); await page.waitForTimeout(500);
    const btt = page.getByRole("button", { name: "Back to top" });
    ok(await btt.isVisible(), `${w} back-to-top visible`);
    await btt.click(); await page.waitForTimeout(1500);
    ok((await page.locator("[data-scroll-root]").evaluate((e) => e.scrollTop)) < 5, `${w} back to top works`);
    await ctx.close();
  }
  // reveal animations use the container as root: a section below the fold stays hidden until scrolled to
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 800 } });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/en`, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    const before = await page.locator("#roadmap .card").first().evaluate((e) => getComputedStyle(e.parentElement).opacity);
    await page.locator("#roadmap").scrollIntoViewIfNeeded(); await page.waitForTimeout(1200);
    const after = await page.locator("#roadmap .card").first().evaluate((e) => getComputedStyle(e.parentElement).opacity);
    ok(Number(before) < 0.5 && Number(after) === 1, `reveal driven by container scroll (before ${before}, after ${after})`);
    // scrollbars hidden
    const sb = await page.evaluate(() => { const s = document.querySelector("[data-scroll-root]"); return { off: s.offsetWidth - s.clientWidth, w: getComputedStyle(s).scrollbarWidth }; });
    ok(sb.off === 0 && sb.w === "none", `scrollbar hidden ${JSON.stringify(sb)}`);
    await ctx.close();
  }
  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
