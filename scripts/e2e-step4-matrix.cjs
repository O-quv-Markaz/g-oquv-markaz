/* Screenshot + sanity matrix for the Step 4 pages: 4 widths x 2 themes x 3 languages x 3 roles, DEV server only
 * (it freezes the server clock). Seeds realistic attendance data on top of the demo data.
 *   SETUP=1 node scripts/e2e-step4-matrix.cjs                   # seed data + clock once
 *   LOCALES=en DEMO_SEED_PASSWORD=... E2E_ADMIN_PHONE=... E2E_ADMIN_PASSWORD=... SHOTS=./shots node scripts/e2e-step4-matrix.cjs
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
const D = (() => { const t = new Date(Date.now() + 5 * 3600e3); for (let i = 1; i <= 7; i++) { const d = new Date(t.getTime() + i * 86400e3); if (d.getUTCDay() === 1) return d.toISOString().slice(0, 10); } })();
const addDays = (k, n) => new Date(Date.parse(k + "T00:00:00Z") + n * 86400e3).toISOString().slice(0, 10);
const NOW = `${D}T10:35:00+05:00`;
const CENTER = { latitude: 40.0725, longitude: 67.9381 };
const problems = []; let pages = 0;
const setNow = (iso) => fetch(`${BASE}/api/dev/now`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ iso }) });

async function setup() {
  await setNow(NOW);
  await prisma.attendance.deleteMany({}); await prisma.lessonException.deleteMany({});
  await prisma.setting.deleteMany({});
  await prisma.setting.createMany({ data: [{ key: "centerLat", value: String(CENTER.latitude) }, { key: "centerLng", value: String(CENTER.longitude) }, { key: "geofenceMode", value: "FLAG" }] });
  const kids = await prisma.group.findFirst({ where: { name: "Kids A1 morning" }, include: { schedule: true, enrollments: true } });
  const elem = await prisma.group.findFirst({ where: { name: "Elementary A2" }, include: { schedule: true, enrollments: true } });
  const rows = [];
  const pattern = ["PRESENT", "PRESENT", "ABSENT", "PRESENT", "EXCUSED", "PRESENT", "PRESENT", "ABSENT"];
  for (const g of [kids, elem]) {
    for (const [si, e] of g.enrollments.entries()) {
      let k = 0;
      for (const back of [28, 21, 14, 7]) for (const s of g.schedule) {
        const date = addDays(D, -back + (s.weekday - 1)); // Mon..Fri of that week
        const status = pattern[(si + k++) % pattern.length];
        rows.push({ studentId: e.studentId, groupId: g.id, scheduleId: s.id, lessonDate: date, startTime: s.startTime, endTime: s.endTime, status, source: status === "EXCUSED" ? "MANUAL" : "QR", checkInAt: status === "PRESENT" ? new Date(`${date}T${s.startTime}:00+05:00`) : null, checkOutAt: status === "PRESENT" ? new Date(`${date}T${s.endTime}:00+05:00`) : null, lateMinutes: status === "PRESENT" && k % 4 === 0 ? 7 : 0 });
      }
    }
  }
  await prisma.attendance.createMany({ data: rows });
  // today: Kids A1 morning (09:00-10:30): present / late / excused / flagged; Elementary A2 starts 11:00 (check-in open at 10:35)
  const mon = kids.schedule.find((s) => s.weekday === 1);
  const today = (i, extra) => ({ studentId: kids.enrollments[i].studentId, groupId: kids.id, scheduleId: mon.id, lessonDate: D, startTime: "09:00", endTime: "10:30", ...extra });
  await prisma.attendance.createMany({ data: [
    today(0, { status: "PRESENT", source: "QR", checkInAt: new Date(`${D}T08:41:00+05:00`) }),
    today(1, { status: "PRESENT", source: "QR", checkInAt: new Date(`${D}T09:08:00+05:00`), lateMinutes: 8 }),
    today(2, { status: "PRESENT", source: "QR", checkInAt: new Date(`${D}T08:55:00+05:00`), checkOutAt: new Date(`${D}T10:25:00+05:00`) }),
    today(3, { status: "EXCUSED", source: "MANUAL", note: "Doctor's note" }),
    today(4, { status: "PRESENT", source: "QR", checkInAt: new Date(`${D}T08:50:00+05:00`), checkInLocationStatus: "OUTSIDE", checkInDistanceMeters: 4200, checkInReviewStatus: "PENDING" }),
  ] });
  // a cancelled past lesson for the sheet
  const wed = kids.schedule.find((s) => s.weekday === 3);
  await prisma.lessonException.create({ data: { groupId: kids.id, scheduleId: wed.id, lessonDate: addDays(D, -5), reason: "Public holiday", createdById: (await prisma.user.findFirst({ where: { role: "ADMIN" } })).id } });
  await prisma.attendance.deleteMany({ where: { groupId: kids.id, scheduleId: wed.id, lessonDate: addDays(D, -5) } });
  console.log("seeded", rows.length + 5, "records; clock", NOW);
}

async function login(browser, phone, password, urlRe, geo = CENTER) {
  const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, geolocation: { ...geo, accuracy: 20 }, permissions: ["geolocation"] });
  const p = await c.newPage();
  await p.goto(`${BASE}/en/login`, { waitUntil: "networkidle", timeout: 120000 });
  await p.fill("#identifier", phone); await p.fill("input[name=password]", password); await p.click("button[type=submit]");
  await p.waitForURL(urlRe, { timeout: 120000 });
  const st = await c.storageState(); await c.close(); return st;
}

(async () => {
  if (process.env.SETUP === "1") { await setup(); await prisma.$disconnect(); return; }
  await setNow(NOW);
  const demoPw = process.env.DEMO_SEED_PASSWORD;
  const browser = await chromium.launch();
  const kids = await prisma.group.findFirst({ where: { name: "Kids A1 morning" }, include: { enrollments: true, teacher: true } });
  const elem = await prisma.group.findFirst({ where: { name: "Elementary A2" }, include: { enrollments: { include: { student: true } } } });
  const li = LOCALES[0] === "en" ? 0 : LOCALES[0] === "uz" ? 1 : 2;
  const flowStudent = elem.enrollments[2 + li].student;   // one per language process: scans can be repeated without clashing
  const dashStudent = elem.enrollments[li].student;
  const states = {
    admin: await login(browser, process.env.E2E_ADMIN_PHONE, process.env.E2E_ADMIN_PASSWORD, /\/en\/admin/),
    teacher: await login(browser, kids.teacher.phone, demoPw, /\/en\/admin/),
    student: await login(browser, dashStudent.phone, demoPw, /\/(en|uz|ru)\/(dashboard|onboarding)/),
    flow: await login(browser, flowStudent.phone, demoPw, /\/(en|uz|ru)\/(dashboard|onboarding)/),
  };
  // /attend keeps the student in their own language, so the preference must match the language being captured
  await prisma.user.updateMany({ where: { id: { in: [dashStudent.id, flowStudent.id] } }, data: { onboardingCompletedAt: new Date(), preferredLocale: LOCALES[0] } });
  const admin = (await (async () => { const c = await browser.newContext({ storageState: states.admin }); return c; })());
  const token = (await (await admin.request.get(`${BASE}/api/attendance/qr-token`)).json());
  await admin.close();
  const link = token.url;
  const month = D.slice(0, 7);
  const spec = {
    admin: [["board", "/admin/attendance"], ["qr", "/admin/attendance/qr"], ["display", "/qr-display", "viewport"], ["settings", "/admin/settings"], ["sheet", `/admin/groups/${kids.id}?tab=attendance&month=${month}`], ["student-tab", `/admin/students/${kids.enrollments[0].studentId}?tab=attendance&month=${month}`], ["dashboard", "/admin"], ["group-settings", `/admin/groups/${kids.id}?tab=settings`], ["group-new", "/admin/groups/new"]],
    teacher: [["board", "/admin/attendance"], ["qr", "/admin/attendance/qr"], ["sheet", `/admin/groups/${kids.id}?tab=attendance&month=${month}`]],
    student: [["dashboard", "/dashboard"], ["scan", "/scan", "camera"], ["attendance", `/attendance?month=${month}`]],
  };
  const IGNORE = /status of (400|401|403|404|413|415|429)|getUserMedia|Permission denied|NotAllowed|NotFound/i;

  for (const loc of LOCALES) for (const theme of THEMES) for (const w of WIDTHS) {
    const tag = `${loc}-${theme}-${w}`;
    const newCtx = (role, geo = true) => browser.newContext({ viewport: { width: w, height: 800 }, storageState: states[role], ...(geo ? { geolocation: { ...CENTER, accuracy: 20 }, permissions: ["geolocation"] } : {}) });
    const visit = async (p, role, name, url, mode) => {
      await p.goto(`${BASE}/${loc}${url}`, { waitUntil: "networkidle", timeout: 120000 });
      if (mode === "camera") { await p.getByTestId("start-camera").click(); await p.locator('[data-testid^="scan-"]').first().waitFor({ timeout: 20000 }).catch(() => problems.push(`camera state missing at ${tag}`)); }
      await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 30)); } window.scrollTo(0, 0); });
      await p.waitForTimeout(700);
      const o = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (o > 1) problems.push(`horizontal overflow ${o}px at ${tag}/${role}/${name}`);
      if (await p.evaluate(() => /MISSING_MESSAGE|Application error|Unhandled Runtime/.test(document.body.innerText))) problems.push(`error text at ${tag}/${role}/${name}`);
      await p.screenshot({ path: path.join(SHOTS, `m-${tag}-${role}-${name}.png`), fullPage: mode !== "viewport" });
      pages++;
    };
    for (const role of Object.keys(spec)) {
      const c = await newCtx(role); const p = await c.newPage();
      p.on("console", (m) => { if (m.type() === "error" && !IGNORE.test(m.text())) problems.push(`console[${tag}/${role}] ${m.text().slice(0, 180)}`); });
      p.on("pageerror", (e) => problems.push(`pageerror[${tag}/${role}] ${e.message.slice(0, 180)}`));
      await c.addInitScript((t) => localStorage.setItem("theme", t), theme);
      for (const [name, url, mode] of spec[role]) await visit(p, role, name, url, mode);
      await c.close();
    }
    // the student scan flow: location question, success, already, invalid QR, no token
    const fresh = () => prisma.attendance.deleteMany({ where: { studentId: flowStudent.id, lessonDate: D } });
    const flow = async (name, url, { geo = true, wait = '[data-testid^="result-"]:not([data-testid="result-title"]):not([data-testid="result-body"])' } = {}) => {
      const c = await newCtx("flow", geo); await c.addInitScript((t) => localStorage.setItem("theme", t), theme);
      const p = await c.newPage();
      p.on("console", (m) => { if (m.type() === "error" && !IGNORE.test(m.text())) problems.push(`console[${tag}/flow] ${m.text().slice(0, 180)}`); });
      p.on("pageerror", (e) => problems.push(`pageerror[${tag}/flow] ${e.message.slice(0, 180)}`));
      await p.goto(url, { waitUntil: "domcontentloaded", timeout: 120000 });
      await p.locator(wait).first().waitFor({ timeout: 60000 }).catch(() => problems.push(`flow state '${name}' missing at ${tag}`));
      await p.waitForTimeout(900);
      const o = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (o > 1) problems.push(`horizontal overflow ${o}px at ${tag}/flow/${name}`);
      await p.screenshot({ path: path.join(SHOTS, `m-${tag}-student-attend-${name}.png`), fullPage: true });
      pages++; await c.close();
    };
    await fresh(); await flow("location", link.replace("/en/", `/${loc}/`), { geo: false, wait: '[data-testid="share-location"]' });
    await fresh(); await flow("success", link.replace("/en/", `/${loc}/`));
    await flow("already", link.replace("/en/", `/${loc}/`));
    await flow("invalid", `${BASE}/${loc}/attend?k=s1.AAAAAAAAAAAAAAAAAAAAAA`);
    await flow("notoken", `${BASE}/${loc}/attend`, { wait: "main" });
  }
  await prisma.$disconnect(); await browser.close();
  console.log(`${LOCALES.join(",")}: ${pages} pages captured`);
  if (problems.length) { console.log("PROBLEMS:"); [...new Set(problems)].forEach((x) => console.log(" -", x)); process.exit(1); }
})().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(2); });
