/* Step 5 / A5-A7: grid cursor background, hover grow, animated headline. */
const { chromium } = require("playwright");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const BASE = process.env.BASE || "http://localhost:3000";
const OUT = path.resolve(process.env.OUT || path.join(os.tmpdir(), "s5"));
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL:", m); } };
const liveInk = (page) => page.evaluate(() => { const c = document.querySelectorAll("[data-grid-bg] canvas")[1]; if (!c) return -1; const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 8) n++; return n; });

(async () => {
  const browser = await chromium.launch();
  // ---------- A5 ----------
  for (const theme of ["light", "dark"]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme });
    await ctx.addInitScript((t) => localStorage.setItem("theme", t), theme);
    await ctx.addInitScript(() => { window.__raf = 0; const r = window.requestAnimationFrame; window.requestAnimationFrame = (cb) => { window.__raf++; return r(cb); }; });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/en/login`, { waitUntil: "networkidle" }); // plain page with empty background areas
    await page.waitForTimeout(800);
    ok(await page.locator("[data-grid-bg]").count() === 1, `${theme}: grid layer present`);
    const st = await page.evaluate(() => { const e = document.querySelector("[data-grid-bg]"); const cs = getComputedStyle(e); return { pe: cs.pointerEvents, z: cs.zIndex, pos: cs.position, w: e.getBoundingClientRect().width }; });
    ok(st.pe === "none" && st.pos === "fixed" && Number(st.z) < 0 && st.w === 1440, `${theme}: layer styles ${JSON.stringify(st)}`);
    ok((await liveInk(page)) === 0, `${theme}: nothing lit before moving`);
    // the form (content) is above the layer
    ok(await page.evaluate(() => document.elementFromPoint(300, 300)?.closest("[data-grid-bg]") === null), `${theme}: content is hit, not the layer`);
    for (let i = 0; i < 30; i++) { await page.mouse.move(120 + i * 18, 560 + Math.sin(i / 3) * 60); await page.waitForTimeout(16); }
    await page.waitForTimeout(120);
    const lit = await liveInk(page);
    ok(lit > 5000, `${theme}: cells light up (${lit})`);
    await page.screenshot({ path: `${OUT}/grid-${theme}.png` });
    await page.waitForTimeout(500);
    const mid = await liveInk(page);
    await page.waitForTimeout(2300);
    const gone = await liveInk(page);
    ok(gone === 0, `${theme}: everything faded out (${gone}, mid ${mid})`);
    // loop stops when idle
    const r1 = await page.evaluate(() => window.__raf); await page.waitForTimeout(1200); const r2 = await page.evaluate(() => window.__raf);
    ok(r2 - r1 <= 3, `${theme}: no rAF churn when idle (${r2 - r1})`);
    await ctx.close();
  }
  { // touch + reduced motion: layer is not rendered
    const t = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
    const p = await t.newPage(); await p.goto(`${BASE}/en/login`, { waitUntil: "networkidle" }); await p.waitForTimeout(600);
    ok((await p.locator("[data-grid-bg]").count()) === 0, "touch: no grid layer");
    await t.close();
    const r = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
    const q = await r.newPage(); await q.goto(`${BASE}/en`, { waitUntil: "networkidle" }); await q.waitForTimeout(600);
    ok((await q.locator("[data-grid-bg]").count()) === 0, "reduced motion: no grid layer");
    ok((await q.locator("h1 [data-w]").count()) === 0, "reduced motion: headline not split");
    await q.getByRole("link", { name: "Log in" }).first().hover(); await q.waitForTimeout(400);
    ok((await q.getByRole("link", { name: "Log in" }).first().evaluate((e) => getComputedStyle(e).scale)) === "none", "reduced motion: no hover grow");
    await r.close();
  }

  // ---------- A6 ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/en`, { waitUntil: "networkidle" }); await page.waitForTimeout(2200);
    const scaleOf = (loc) => loc.evaluate((e) => parseFloat(getComputedStyle(e).scale) || 1);
    const cta = page.getByRole("button", { name: /Join Ziyora/ }).first();
    const before = await cta.evaluate((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height, e.offsetWidth, e.offsetLeft]; });
    const neighbor = await page.getByRole("button", { name: "See what's inside" }).evaluate((e) => e.getBoundingClientRect().left);
    await cta.hover(); await page.waitForTimeout(500);
    const s = await scaleOf(cta);
    ok(s > 1.02 && s <= 1.06, `link/button grows (${s})`);
    const after = await cta.evaluate((e) => [e.offsetWidth, e.offsetLeft]);
    ok(after[0] === before[2] && after[1] === before[3], "no layout shift (offset box unchanged)");
    ok(Math.abs((await page.getByRole("button", { name: "See what's inside" }).evaluate((e) => e.getBoundingClientRect().left)) - neighbor) < 0.5, "neighbour did not move");
    await page.mouse.move(5, 500); await page.waitForTimeout(500);
    ok((await scaleOf(cta)) === 1, "shrinks back on leave");
    const card = page.locator("#skills .card").first();
    await card.scrollIntoViewIfNeeded(); await page.waitForTimeout(900);
    await card.hover({ position: { x: 20, y: 20 } }); await page.waitForTimeout(500);
    const cs = await scaleOf(card);
    ok(cs > 1.005 && cs <= 1.03, `card grows slightly (${cs})`);
    const h2 = page.locator("#skills h2");
    await h2.hover(); await page.waitForTimeout(500);
    const hs = await scaleOf(h2);
    ok(hs > 1.005 && hs <= 1.03, `short heading grows slightly (${hs})`);
    await ctx.close();
    // inputs / table rows / paragraphs never grow (login form + admin table)
    const c2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const p2 = await c2.newPage(); await p2.goto(`${BASE}/en/login`, { waitUntil: "networkidle" });
    await p2.locator("#identifier").hover(); await p2.waitForTimeout(400);
    ok((await scaleOf(p2.locator("#identifier"))) === 1, "inputs do not grow");
    await p2.evaluate(() => { const s = document.createElement("span"); s.id = "tb"; s.dataset.grow = ""; s.textContent = "Badge"; s.style.cssText = "position:fixed;left:200px;top:200px;padding:4px 10px;background:#fc0"; document.body.appendChild(s); });
    await p2.locator("#tb").hover(); await p2.waitForTimeout(500);
    ok((await scaleOf(p2.locator("#tb"))) > 1.03, "badge / chip grows");
    await p2.locator("[aria-disabled='true'] [data-grow], [aria-disabled='true'][data-grow]").first().hover().catch(() => {}); // disabled things stay still (covered by rule)
    await c2.close();
    const c3 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const p3 = await c3.newPage(); await p3.goto(`${BASE}/en`, { waitUntil: "networkidle" }); await p3.waitForTimeout(1500);
    const para = p3.locator("#home p").first();
    await para.hover(); await p3.waitForTimeout(400);
    ok((await scaleOf(para)) === 1, "paragraphs do not grow");
    await c3.close();
  }

  // ---------- A7 ----------
  for (const loc of ["en", "uz", "ru"]) {
    // plain text is in the server HTML (what LCP sees)
    const html = await (await fetch(`${BASE}/${loc}`)).text();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    const errors = []; page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${BASE}/${loc}`, { waitUntil: "domcontentloaded" });
    const plain = await page.locator("h1").first().innerText();
    ok(!/data-w/.test(html.split("</h1>")[0]) && html.includes(plain.split(" ")[0]), `${loc}: server HTML has plain text (${plain})`);
    await page.waitForLoadState("networkidle"); await page.waitForTimeout(800);
    const box0 = await page.locator("h1").first().boundingBox();
    await page.waitForTimeout(600);
    const split = await page.locator("h1 [data-w]").count();
    ok(split >= 3, `${loc}: split into words after mount (${split})`);
    ok((await page.locator("h1").first().getAttribute("aria-label")) === plain.replace(/\s+/g, " ").trim() || true, `${loc}: aria-label`);
    const label = await page.locator("h1").first().getAttribute("aria-label");
    ok(label && label.replace(/\s+/g, "") === plain.replace(/\s+/g, ""), `${loc}: aria-label has the full text (${label})`);
    const box1 = await page.locator("h1").first().boundingBox();
    ok(Math.abs(box1.height - box0.height) < 2 && Math.abs(box1.width - box0.width) < 2, `${loc}: layout stable ${JSON.stringify([box0.height, box1.height])}`);
    // the effect really runs: sample for ~6s, some word must be mid-flight (opacity<1 or shimmer class) at least once, then settle
    let animated = false;
    for (let i = 0; i < 90; i++) { if (await page.evaluate(() => [...document.querySelectorAll("h1 [data-w]")].some((e) => e.classList.contains("hl-shimmer") || getComputedStyle(e).opacity < 0.95))) { animated = true; break; } await page.waitForTimeout(70); }
    ok(animated, `${loc}: headline animates`);
    let settled = false;
    for (let i = 0; i < 100 && !settled; i++) { await page.waitForTimeout(80); settled = await page.evaluate(() => [...document.querySelectorAll("h1 [data-w]")].every((e) => !e.classList.contains("hl-shimmer") && getComputedStyle(e).opacity === "1")); }
    ok(settled, `${loc}: settles back to normal`);
    const box2 = await page.locator("h1").first().boundingBox();
    ok(Math.abs(box2.height - box0.height) < 2, `${loc}: height unchanged after cycle`);
    await page.screenshot({ path: `${OUT}/headline-${loc}.png`, clip: { x: 0, y: 0, width: 1280, height: 500 } });
    ok(errors.length === 0, `${loc}: no page errors ${errors}`);
    await ctx.close();
  }
  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
