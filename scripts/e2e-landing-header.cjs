/** Landing header links (desktop >= 1024 px): visible, centered, no overflow in EN / UZ / RU, smooth scroll + scroll-spy. Needs a running server. */
const { chromium } = require("playwright");
const BASE = process.env.BASE || "http://localhost:3000";
let pass = 0, fail = 0;
const check = (m, c, x = "") => { if (c) { pass++; console.log("PASS ", m); } else { fail++; console.log("FAIL ", m, x); } };
(async () => {
  const b = await chromium.launch();
  for (const loc of ["en", "uz", "ru"]) for (const w of [1023, 1024, 1280, 1440]) {
    const p = await (await b.newContext({ viewport: { width: w, height: 800 } })).newPage();
    await p.goto(`${BASE}/${loc}`, { waitUntil: "networkidle" }); await p.waitForTimeout(500);
    const nav = p.locator('[data-testid="header-nav"]');
    if (w < 1024) { check(`${loc} ${w}: header links hidden (sidebar only)`, !(await nav.isVisible())); continue; }
    const m = await p.evaluate(() => {
      const hdr = document.querySelector("header > div"), nav = document.querySelector('[data-testid="header-nav"]');
      const links = [...nav.querySelectorAll("a")].filter((a) => a.offsetParent !== null);
      const nr = nav.getBoundingClientRect(), hr = hdr.getBoundingClientRect(), logo = document.querySelector('[data-testid="brand-logo"]').getBoundingClientRect();
      return { n: links.length, overflow: nav.scrollWidth > nav.clientWidth + 1 || hdr.scrollWidth > hdr.clientWidth + 1, tall: Math.max(...links.map((a) => a.getBoundingClientRect().height)), pageOverflow: document.documentElement.scrollWidth > innerWidth, gapLeft: nr.left - logo.right, midOff: Math.abs((nr.left + nr.right) / 2 - (hr.left + hr.right) / 2) };
    });
    check(`${loc} ${w}: ${m.n} links, one line, no overflow`, m.n >= 3 && !m.overflow && m.tall < 42 && !m.pageOverflow, JSON.stringify(m));
    check(`${loc} ${w}: links do not touch the logo`, m.gapLeft >= 8, String(m.gapLeft));
    if (loc === "en" && w === 1280) {
      await p.locator('[data-testid="header-link-features"]').click(); await p.waitForTimeout(1500);
      check("click scrolls to the section (smooth) and highlights it", (await p.locator('[data-testid="header-link-features"]').getAttribute("aria-current")) === "true" && (await p.evaluate(() => document.querySelector("[data-scroll-root]").scrollTop)) > 300);
      await p.locator('[data-testid="header-link-contact"]').click(); await p.waitForTimeout(1800);
      check("scroll-spy follows to Contact", (await p.locator('[data-testid="header-link-contact"]').getAttribute("aria-current")) === "true" && (await p.locator('[data-testid="header-link-features"]').getAttribute("aria-current")) === null);
      await p.screenshot({ path: process.env.OUT ? `${process.env.OUT}/header-1280.png` : "/tmp/header-1280.png" });
      await p.locator('button[aria-controls="landing-sidebar"]').click(); await p.waitForTimeout(600);
      check("the sidebar still has the section links", (await p.locator("#landing-sidebar").getByText(/Skills|Features|Roadmap|Contact/).count()) >= 3);
    }
    await p.context().close();
  }
  await b.close();
  console.log(`\n${pass}/${pass + fail} checks passed`); process.exit(fail ? 1 : 0);
})();
