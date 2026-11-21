/* End-to-end verification with Playwright. Needs the dev server on :3000 and an admin created
 * with `pnpm create-admin`. Usage:
 *   E2E_ADMIN_PHONE="+998 99 000 00 01" E2E_ADMIN_PASSWORD="..." SHOTS=./shots node scripts/e2e-verify.cjs
 * Credentials come from env only. Test students are created with random phone numbers. */
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");

const BASE = process.env.BASE_URL || "http://localhost:3000";
const SHOTS = path.resolve(process.env.SHOTS || "./e2e-shots");
const ADMIN = { phone: process.env.E2E_ADMIN_PHONE, password: process.env.E2E_ADMIN_PASSWORD };
const PASSWORD = "Student-Pass-" + Math.random().toString(36).slice(2, 8) + "9";
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
const problems = [];
const check = (name, ok, extra = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`); if (!ok) problems.push(name); };
const rnd = () => { const d = String(Math.floor(Math.random() * 1e8)).padStart(8, "0"); return `+998 9${d[0]} ${d.slice(1, 4)} ${d.slice(4, 6)} ${d.slice(6, 8)}`; };

async function makeImages() {
  const dir = path.join(SHOTS, "_fixtures"); fs.mkdirSync(dir, { recursive: true });
  const mk = (w, h, f) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 16, g: 138, b: 177 } } })
    .composite([{ input: Buffer.from(`<svg width="${w}" height="${h}"><defs><linearGradient id="g"><stop offset="0" stop-color="#F04770"/><stop offset="1" stop-color="#FFD167"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><circle cx="${w / 2}" cy="${h / 2}" r="${h / 4}" fill="#073A4B"/></svg>`) }]);
  await mk(900, 900).jpeg().toFile(path.join(dir, "avatar.jpg"));
  await mk(2000, 800).png().toFile(path.join(dir, "cover.png"));
  await mk(500, 500).jpeg().toFile(path.join(dir, "avatar2.jpg"));
  return dir;
}

function watch(page, tag) {
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource: the server responded with a status of (401|403|404|413|415)/.test(m.text())) problems.push(`console[${tag}] ${m.text().slice(0, 200)}`); });
  page.on("pageerror", (e) => problems.push(`pageerror[${tag}] ${e.message.slice(0, 200)}`));
}

async function setTheme(ctx, theme) { await ctx.addInitScript((t) => localStorage.setItem("theme", t), theme); }
async function overflow(page, tag) {
  const o = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (o > 1) problems.push(`horizontal overflow ${o}px at ${tag}`);
}
async function shot(page, name) { await page.waitForTimeout(700); await page.screenshot({ path: path.join(SHOTS, name + ".png"), fullPage: true }); }

async function register(page, locale, { name, ph, email = "", dob = "2005-03-14" }) {
  await page.goto(`${BASE}/${locale}/register`, { waitUntil: "networkidle" });
  await page.fill("#fullName", name);
  await page.fill("#phone", ph);
  if (email) await page.fill("#email", email);
  const pw = page.locator('input[autocomplete="new-password"]');
  await pw.nth(0).fill(PASSWORD); await pw.nth(1).fill(PASSWORD);
  await page.fill("#dob", dob);
  await page.click('button[type="submit"]');
  await page.waitForURL(`**/${locale}/onboarding`, { timeout: 20000 });
}

/** Answer every question with keyboard: "1" picks the first option, Enter moves on. */
async function runSurvey(page, { skipLast = false, other = false } = {}) {
  const total = 11;
  for (let i = 0; i < total; i++) {
    await page.waitForTimeout(450);
    if (i === 3 && other) {
      await page.keyboard.press("7");
      await page.fill('input[maxlength="120"]', "Open my own school");
      await page.locator('input[maxlength="120"]').blur();
    } else if (i === 10 && skipLast) {
      const skip = page.locator("button", { hasText: /^(Skip|Oʻtkazib yuborish|Пропустить)$/ });
      await skip.click();
      break;
    } else {
      await page.keyboard.press("1");
      if (i === 1) await page.keyboard.press("7"); // "I don't know" shows the placement note
    }
    await page.waitForTimeout(250);
    await page.keyboard.press("Enter");
  }
}

(async () => {
  const dir = await makeImages();
  const browser = await chromium.launch();
  const locales = ["en", "uz", "ru"];

  // ---------- A. Functional flow (en, 1440, light) ----------
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await setTheme(ctx, "light");
  const page = await ctx.newPage(); watch(page, "flow");
  const user = { name: "Madina Karimova", ph: rnd(), email: `madina${Date.now()}@example.com` };

  await page.goto(`${BASE}/`); check("/ redirects to /en", page.url().endsWith("/en"), page.url());
  await page.goto(`${BASE}/en/dashboard`); check("anonymous /dashboard -> login", /\/en\/login\?callbackUrl/.test(page.url()));

  // client validation + guardian hint
  await page.goto(`${BASE}/en/register`, { waitUntil: "networkidle" });
  await page.fill("#dob", "2014-01-01");
  check("minor sees guardian hint", await page.getByText(/under 18/i).first().isVisible());
  await page.click('button[type="submit"]');
  check("empty register shows validation messages", (await page.locator('[role="alert"]').count()) >= 4);
  await page.fill("#phone", "+998 12 345"); await page.locator("#phone").blur();
  await page.fill("#fullName", "A"); await page.click('button[type="submit"]');
  check("invalid phone message", await page.getByText(/valid Uzbek number/).first().isVisible());
  await shot(page, "flow-register-errors");

  await register(page, "en", user);
  check("register -> onboarding", page.url().includes("/en/onboarding"));
  await page.waitForTimeout(800); await shot(page, "flow-onboarding-q1");
  await page.goto(`${BASE}/en/dashboard`);
  check("unfinished survey blocks dashboard", page.url().includes("/onboarding"));
  await page.waitForLoadState("networkidle"); await page.waitForTimeout(1500); // let the survey hydrate before using the keyboard
  // resume check: answer 2, reload, still on q3
  await page.keyboard.press("1"); await page.keyboard.press("Enter"); await page.waitForTimeout(700);
  await page.keyboard.press("2"); await page.waitForTimeout(500); await page.keyboard.press("Enter"); await page.waitForTimeout(900);
  await page.reload({ waitUntil: "networkidle" });
  check("survey resumes at first unanswered question", await page.getByText(/Question 3 of 11/).isVisible());
  await shot(page, "flow-onboarding-q3");
  // finish the rest: q3..q11 (use 'other' for q4 and skip q11)
  for (let i = 2; i < 11; i++) {
    await page.waitForTimeout(450);
    if (i === 3) { await page.keyboard.press("7"); await page.fill('input[maxlength="120"]', "Open my own school"); await page.locator('input[maxlength="120"]').blur(); await shot(page, "flow-onboarding-other"); }
    else if (i === 10) { await page.getByRole("button", { name: "Skip" }).click(); break; }
    else await page.keyboard.press("1");
    await page.waitForTimeout(250); await page.keyboard.press("Enter");
  }
  await page.getByText(/You're all set/).waitFor({ timeout: 15000 });
  check("finish screen shows summary", await page.getByText("Your learning profile").first().isVisible());
  await page.waitForTimeout(1500); await shot(page, "flow-onboarding-finish");
  await page.getByRole("button", { name: /Go to dashboard/ }).click();
  await page.waitForURL("**/en/dashboard", { timeout: 15000 });
  await page.getByText("Hi, Madina!").waitFor({ timeout: 15000 });
  check("dashboard greets the real name", true);
  check("daily goal comes from the survey (first option = 10 min)", await page.getByText(/of 10 minutes/).isVisible());
  await shot(page, "flow-dashboard");

  // profile
  await page.goto(`${BASE}/en/profile`, { waitUntil: "networkidle" });
  await page.fill("#p-name", "Madina K. Karimova"); await page.fill("#p-bio", "I love English.");
  await page.fill("#p-tag", "music"); await page.keyboard.press("Enter");
  await page.locator("form:has(#p-name) button[type=submit]").click();
  await page.locator("[data-sonner-toast]").filter({ hasText: "Profile saved" }).first().waitFor({ timeout: 10000 });
  check("profile saved toast", true);
  const upload = async (testid, file, expectSize) => {
    await page.setInputFiles(`[data-testid=${testid}]`, path.join(dir, file));
    await page.locator(".reactEasyCrop_CropArea").waitFor();
    await page.waitForTimeout(700);
    await page.waitForFunction(() => !document.querySelector("[data-sonner-toast]"), null, { timeout: 12000 }).catch(() => {});
    await page.locator("[role=dialog] button").filter({ hasText: /Save photo/ }).click();
    await page.locator("[data-sonner-toast]").filter({ hasText: "Photo updated" }).first().waitFor({ timeout: 15000 });
  };
  await upload("avatar-input", "avatar.jpg"); check("avatar uploaded", true);
  await upload("cover-input", "cover.png"); check("cover uploaded", true);
  const avatarUrl1 = await page.locator("img[src^='/api/files/avatars']").first().getAttribute("src");
  await upload("avatar-input", "avatar2.jpg");
  await page.waitForTimeout(500);
  const avatarUrl2 = await page.locator("img[src^='/api/files/avatars']").first().getAttribute("src");
  check("replacing avatar changes URL", avatarUrl1 !== avatarUrl2);
  const old = await page.evaluate((u) => fetch(u, { cache: "no-store" }).then((r) => r.status), avatarUrl1);
  check("old avatar file is deleted", old === 404, `status ${old}`);
  const files = fs.readdirSync(path.resolve("storage/avatars", fs.readdirSync(path.resolve("storage/avatars"))[0]));
  check("exactly one avatar file stored for the user", files.length === 1, files.join());
  const dirAv = path.resolve("storage/avatars"); const uid = fs.readdirSync(dirAv).find((d) => fs.readdirSync(path.join(dirAv, d)).length) ;
  const av = await sharp(path.join(dirAv, uid, fs.readdirSync(path.join(dirAv, uid))[0])).metadata();
  check("avatar stored as 512x512 webp", av.format === "webp" && av.width === 512 && av.height === 512, `${av.format} ${av.width}x${av.height}`);
  const dirCv = path.resolve("storage/covers"); const cuid = fs.readdirSync(dirCv)[0];
  const cv = await sharp(path.join(dirCv, cuid, fs.readdirSync(path.join(dirCv, cuid))[0])).metadata();
  check("cover stored as 1600x600 webp", cv.format === "webp" && cv.width === 1600 && cv.height === 600, `${cv.format} ${cv.width}x${cv.height}`);

  // server-side validation of uploads
  const bad = await page.evaluate(async () => {
    const fd = new FormData(); fd.append("file", new Blob(["<script>alert(1)</script>"], { type: "image/jpeg" }), "evil.jpg");
    const a = await fetch("/api/profile/image/avatar", { method: "POST", body: fd });
    const fd2 = new FormData(); fd2.append("file", new Blob([new Uint8Array(5 * 1024 * 1024 + 10)], { type: "image/png" }), "big.png");
    const b = await fetch("/api/profile/image/avatar", { method: "POST", body: fd2 });
    const c = await fetch("/api/profile/image/nope", { method: "POST", body: new FormData() });
    return [a.status, b.status, c.status];
  });
  check("fake image rejected by magic bytes (415)", bad[0] === 415, String(bad[0]));
  check("oversized upload rejected (413)", bad[1] === 413, String(bad[1]));
  check("unknown upload kind (404)", bad[2] === 404, String(bad[2]));

  // goals dialog (reuses the survey) + security
  await page.getByRole("button", { name: /Edit answers/ }).click();
  await page.locator("[role=dialog]").waitFor(); await page.waitForTimeout(700);
  await shot(page, "flow-goals-dialog");
  await page.keyboard.press("Escape");
  await page.locator("[role=dialog]").waitFor({ state: "detached" });
  const pwInputs = page.locator('form:has-text("Change password") input');
  await pwInputs.nth(0).fill("wrong-current-1"); await pwInputs.nth(1).fill("Another-Pass-77"); await pwInputs.nth(2).fill("Another-Pass-77");
  await page.locator('form:has-text("Change password") button[type=submit]').click();
  await page.getByText("The current password is wrong.").waitFor({ timeout: 10000 });
  check("wrong current password rejected", true);
  await pwInputs.nth(0).fill(PASSWORD);
  await page.locator('form:has-text("Change password") button[type=submit]').click();
  await page.locator("[data-sonner-toast]").filter({ hasText: "Password changed" }).first().waitFor({ timeout: 10000 });
  check("password changed", true);
  const NEWPW = "Another-Pass-77";
  await shot(page, "flow-profile");
  const html = await page.content();
  check("password hash never in page HTML", !/\$2[aby]\$/.test(html) && !/passwordHash/.test(html));

  // logout/login
  await page.locator('button[aria-haspopup="menu"]:not(#next-logo)').click();
  await page.locator('[role=menuitem][type=submit]').click();
  await page.waitForURL("**/en/login", { timeout: 15000 });
  check("logout -> login page", true);
  await page.goto(`${BASE}/en/profile`); check("after logout /profile needs login", page.url().includes("/login"));
  await page.goto(`${BASE}/en/login`, { waitUntil: "networkidle" });
  await page.fill("#identifier", "wrong"); await page.fill('input[name=password]', "x"); await page.click('button[type=submit]');
  await page.getByText(/valid phone number or email/).waitFor({ timeout: 10000 });
  check("invalid identifier message", true);
  await page.fill("#identifier", user.ph); await page.fill('input[name=password]', "definitely-wrong"); await page.click('button[type=submit]');
  await page.getByText("The phone, email or password is wrong.").waitFor();
  const msgWrongPw = await page.locator('[role=alert]').first().innerText();
  await page.fill("#identifier", "+998 91 000 00 00"); await page.click('button[type=submit]');
  await page.waitForTimeout(1200);
  const msgNoUser = await page.locator('[role=alert]').first().innerText();
  check("no user enumeration: same message for wrong password and unknown phone", msgWrongPw === msgNoUser);
  await page.fill("#identifier", user.email.toUpperCase()); await page.fill('input[name=password]', NEWPW); await page.click('button[type=submit]');
  await page.waitForURL("**/en/dashboard", { timeout: 20000 });
  check("login with email (case-insensitive) and new password", true);
  await page.goto(`${BASE}/en/login`); check("logged-in user visiting /login is redirected", page.url().includes("/dashboard"));
  await page.goto(`${BASE}/en/profile`, { waitUntil: "networkidle" });
  check("name persisted after relogin", (await page.inputValue("#p-name")) === "Madina K. Karimova");

  // language + theme choices persist to the database for logged-in users
  const { PrismaClient } = require("@prisma/client"); const prisma = new PrismaClient();
  await page.goto(`${BASE}/en/dashboard`, { waitUntil: "networkidle" });
  await page.locator('[role=group][aria-label=Language] button', { hasText: "UZ" }).click();
  await page.waitForURL("**/uz/dashboard", { timeout: 15000 });
  await page.locator('button[aria-label]').filter({ has: page.locator("svg") }).nth(0).waitFor();
  await page.waitForTimeout(800);
  const cookies = await ctx.cookies(); 
  check("language choice saved in NEXT_LOCALE cookie", cookies.some((c) => c.name === "NEXT_LOCALE" && c.value === "uz"));
  let row = await prisma.user.findFirst({ where: { email: user.email.toLowerCase() } });
  check("language choice saved in the database", row && row.preferredLocale === "uz", row && row.preferredLocale);
  await page.locator("button", { has: page.locator("svg.lucide-moon") }).click();
  await page.waitForTimeout(900);
  row = await prisma.user.findFirst({ where: { email: user.email.toLowerCase() } });
  check("theme choice saved in the database", row && row.preferredTheme === "dark", row && row.preferredTheme);
  await prisma.$disconnect();
  await page.goto(`${BASE}/`); check("cookie wins on /: redirects to saved locale", page.url().endsWith("/uz"), page.url());
  await page.goto(`${BASE}/en/dashboard`);

  // role access
  await page.goto(`${BASE}/en/admin`);
  check("student opening /admin gets 403 page", (await page.getByText("You can't open this page").isVisible()));
  const resp = await page.request.get(`${BASE}/en/admin`); check("403 status code", resp.status() === 403, String(resp.status()));
  await shot(page, "flow-403");

  // rate limiting on login
  const rctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const rl = await rctx.newPage(); watch(rl, "rl");
  await rl.goto(`${BASE}/en/login`, { waitUntil: "networkidle" });
  let limited = false; const rlPhone = rnd();
  for (let i = 0; i < 10 && !limited; i++) {
    await rl.fill("#identifier", rlPhone); await rl.fill("input[name=password]", "bad-password-" + i); await rl.click("button[type=submit]");
    await rl.waitForTimeout(700);
    limited = await rl.getByText(/Too many attempts/).isVisible();
  }
  check("login rate limit kicks in", limited);

  // duplicate registration is vague
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p2 = await ctx2.newPage(); watch(p2, "dup");
  await p2.goto(`${BASE}/en/register`, { waitUntil: "networkidle" });
  await p2.fill("#fullName", "Dup User"); await p2.fill("#phone", user.ph);
  const pw2 = p2.locator('input[autocomplete="new-password"]'); await pw2.nth(0).fill("Dup-Password-1"); await pw2.nth(1).fill("Dup-Password-1");
  await p2.fill("#dob", "2001-01-01"); await p2.click('button[type=submit]');
  await p2.getByText(/couldn't create an account with these details/).waitFor({ timeout: 10000 });
  check("duplicate phone gives vague error", true);
  await ctx2.close(); await rctx.close(); await ctx.close();

  // ---------- B. Admin role ----------
  if (ADMIN.phone && ADMIN.password) {
    const actx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const ap = await actx.newPage(); watch(ap, "admin");
    await ap.goto(`${BASE}/en/login`, { waitUntil: "networkidle" });
    await ap.fill("#identifier", ADMIN.phone); await ap.fill("input[name=password]", ADMIN.password); await ap.click("button[type=submit]");
    await ap.waitForURL("**/en/admin", { timeout: 20000 });
    check("admin login lands on /admin", true);
    await ap.goto(`${BASE}/en/dashboard`);
    await ap.waitForURL("**/en/admin", { timeout: 20000 }).catch(() => {});
    check("admin opening the student /dashboard is sent to /admin", ap.url().endsWith("/en/admin"), ap.url());
    await ap.goto(`${BASE}/en/profile`);
    check("admin opening another student page (/profile) gets 403", await ap.getByText("You can't open this page").isVisible());
    await ap.goto(`${BASE}/en/admin/profile`, { waitUntil: "networkidle" });
    check("admin profile page renders with shared components", await ap.locator("#p-name").isVisible());
    await shot(ap, "flow-admin-profile");
    await ap.goto(`${BASE}/en/register`); check("admin visiting /register is redirected", ap.url().endsWith("/en/admin"));
    await actx.close();
  } else console.log("SKIP admin checks (E2E_ADMIN_* not set)");

  // ---------- C. Matrix: widths x themes x locales ----------
  const states = {};
  for (const loc of locales) {
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 } }); watch(await c.newPage(), "reg-" + loc);
    const p = (c.pages())[0];
    await register(p, loc, { name: loc === "ru" ? "Мадина Каримова" : loc === "uz" ? "Gʻulom Oʻrinboyev" : "Aziza Tosheva", ph: rnd() });
    await runSurvey(p, { skipLast: false });
    await p.getByRole("button", { name: /.+/ }).filter({ hasText: /dashboard|panel|кабинет/i }).first().waitFor({ timeout: 15000 });
    states[loc] = await c.storageState(); await c.close();
  }
  const widths = [360, 768, 1024, 1440];
  for (const loc of locales) for (const theme of ["light", "dark"]) for (const w of widths) {
    const tag = `${loc}-${theme}-${w}`;
    // anonymous pages
    const ac = await browser.newContext({ viewport: { width: w, height: 800 } }); await setTheme(ac, theme);
    const ap = await ac.newPage(); watch(ap, tag);
    for (const [name, url] of [["login", `/${loc}/login`], ["register", `/${loc}/register`], ["landing", `/${loc}`]]) {
      await ap.goto(BASE + url, { waitUntil: "networkidle" });
      if (name === "landing") await ap.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 400) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 80)); } window.scrollTo(0, 0); });
      await overflow(ap, `${tag}/${name}`); await shot(ap, `${tag}-${name}`);
    }
    await ac.close();
    // signed-in pages
    const sc = await browser.newContext({ viewport: { width: w, height: 800 }, storageState: states[loc] }); await setTheme(sc, theme);
    const sp = await sc.newPage(); watch(sp, tag);
    for (const [name, url] of [["onboarding", `/${loc}/onboarding`], ["dashboard", `/${loc}/dashboard`], ["profile", `/${loc}/profile`]]) {
      await sp.goto(BASE + url, { waitUntil: "networkidle" });
      if (name === "profile") await sp.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 400) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 80)); } window.scrollTo(0, 0); });
      await overflow(sp, `${tag}/${name}`); await shot(sp, `${tag}-${name}`);
    }
    await sc.close();
  }

  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  if (problems.length) { console.log("\nPROBLEMS:"); [...new Set(problems)].forEach((p) => console.log(" -", p)); }
  process.exit(failed || problems.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
