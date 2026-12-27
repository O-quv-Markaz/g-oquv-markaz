/**
 * Stage 5 (Excel import): end-to-end checks against the PRODUCTION server (pnpm build && pnpm start).
 * Builds a sample workbook with exceljs, uploads it through the real page, reads the errors, imports, and finds the students in the list.
 * Test data: e-mails / names with "ImpTest", phones +99871000A…; removes everything at the end. The password is random and never printed.
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");
try { process.loadEnvFile(path.join(__dirname, "..", ".env")); } catch { /* optional */ }
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const ExcelJS = require("exceljs");

const BASE = process.env.BASE || "http://localhost:3000";
const PW = crypto.randomBytes(12).toString("base64url") + "aA1";
const db = new PrismaClient();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "imp-e2e-"));
let pass = 0, fail = 0; const problems = [];
const check = (m, c, extra = "") => { if (c) { pass++; console.log("PASS ", m); } else { fail++; problems.push(m + (extra ? " - " + extra : "")); console.log("FAIL ", m, extra); } };
const T = (p, id) => p.locator(`[data-testid="${id}"]:visible`);
const go = async (p, url) => { const r = await p.goto(`${BASE}${url}`, { waitUntil: "networkidle", timeout: 120000 }); await p.waitForTimeout(400); return r; };
const RAW = /\bimp\.[a-z][A-Za-z_]+(\.[a-zA-Z_]+)+\b/;
const PHONES = ["+998710010001", "+998710010002", "+998710010003", "+998710010004", "+998710010005", "+998710010006", "+998710010010", "+998710010011"];
const HEAD = ["Oʻquvchi ismi*", "Oʻquvchi familiyasi*", "Telefon raqami*", "Tugʻilgan sanasi", "Jinsi", "Guruh nomi", "Ota-ona ismi", "Ota-ona telefoni", "Qarindoshlik", "Oylik toʻlov summasi", "Izoh"];

async function login(browser, phone, w = 1280) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, acceptDownloads: true });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/en/login`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
  await p.fill("#identifier", phone); await p.fill("input[name=password]", PW); await p.click("button[type=submit]");
  await p.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 120000 });
  return { ctx, p };
}
async function cleanup() {
  const ids = (await db.user.findMany({ where: { OR: [{ email: { endsWith: "@imptest.invalid" } }, { phone: { in: PHONES } }, { fullName: { contains: "ImpTest" } }] }, select: { id: true } })).map((u) => u.id);
  await db.importBatch.deleteMany({ where: { OR: [{ fileName: { startsWith: "imptest" } }] } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } }).catch(() => {});
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: ids } }] } });
  await db.group.deleteMany({ where: { name: { startsWith: "ImpTest" } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}
async function sample(file, rows, head = HEAD) {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("S");
  ws.addRow(head); rows.forEach((r) => ws.addRow(r));
  await wb.xlsx.writeFile(file);
}

(async () => {
  await cleanup();
  const browser = await chromium.launch();
  const hash = await bcrypt.hash(PW, 10);
  const mk = (n, role, name) => db.user.create({ data: { role, fullName: name, nameSearch: name.toLowerCase(), phone: `+99871001010${n}`, email: `u${n}@imptest.invalid`, passwordHash: hash, onboardingCompletedAt: new Date() } });
  const admin = await mk(0, "ADMIN", "Admin ImpTest"), teacher = await mk(1, "TEACHER", "Teacher ImpTest");
  const group = await db.group.create({ data: { name: "ImpTest Group", level: "A1", teacherId: teacher.id, capacity: 1, monthlyFee: 400000, startDate: new Date() } });

  const good = path.join(tmp, "good.xlsx");
  await sample(good, [
    ["Aziza", "ImpTestKarimova", "+998 71 001 00 01", "14.05.2012", "Qiz", "ImpTest Group", "Dilfuza ImpTest", "+998 71 001 00 05", "Ona", 450000, "birinchi"],
    ["Bobur", "ImpTestKarimov", "71 001 00 02", "2010-09-03", "Oʻgʻil", "ImpTest Group", "Dilfuza ImpTest", "71 001 00 05", "Ona", "", ""],
    ["", "ImpTestNoName", "71 001 00 03"],
    ["Dup", "ImpTestDup", "71 001 00 01"],
    ["Bad", "ImpTestPhone", "12345"],
  ]);

  // ---- teacher cannot import
  const TE = await login(browser, teacher.phone);
  const tr = await TE.p.request.post(`${BASE}/api/import/students`, { multipart: { file: { name: "good.xlsx", mimeType: "application/octet-stream", buffer: fs.readFileSync(good) }, mode: "preview" } });
  check("teacher is refused by the import API", tr.status() === 403);
  check("teacher is refused by the template download", (await TE.p.request.get(`${BASE}/api/import/template`)).status() === 403);
  await go(TE.p, "/en/admin/import");
  check("teacher cannot open the import page", /\/403/.test(TE.p.url()) || (await TE.p.locator("body").innerText()).toLowerCase().includes("access"), TE.p.url());
  await TE.ctx.close();

  // ---- admin
  const AD = await login(browser, admin.phone);
  const p = AD.p;
  await go(p, "/en/admin/students");
  check("students page links to the import", await T(p, "import-link").count() === 1);
  await go(p, "/en/admin/import");
  check("import page opens without raw keys", !RAW.test(await p.locator("body").innerText()));

  // template
  const [dl] = await Promise.all([p.waitForEvent("download"), T(p, "imp-template").click()]);
  const tpl = path.join(tmp, "template.xlsx"); await dl.saveAs(tpl);
  const twb = new ExcelJS.Workbook(); await twb.xlsx.readFile(tpl);
  const tws = twb.worksheets[0];
  check("template: translated headers in the first row (English page here; Uzbek is the default language)", String(tws.getRow(1).getCell(1).value).startsWith("First name") && tws.getRow(1).cellCount >= 11);
  check("template: 3 example rows and a note on the header", tws.actualRowCount === 4 && !!tws.getRow(1).getCell(1).note);
  check("template: explanation and group sheets exist", twb.worksheets.length === 3 && twb.worksheets[1].getColumn(1).values.includes("ImpTest Group"));

  // the downloaded template with only examples: nothing to import
  await p.setInputFiles('[data-testid="imp-file"]', tpl);
  await p.click('[data-testid="imp-check"]');
  await p.waitForSelector('[data-testid="imp-error"]', { timeout: 30000 });
  check("template with only examples: nothing to import", true);

  // wrong type
  const fake = path.join(tmp, "fake.xlsx"); fs.writeFileSync(fake, Buffer.from([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0]));
  await p.setInputFiles('[data-testid="imp-file"]', fake);
  await p.click('[data-testid="imp-check"]');
  await p.waitForSelector('[data-testid="imp-error"]', { timeout: 30000 });
  check("a renamed executable is refused", /type|only/i.test(await T(p, "imp-error").innerText()));

  // the real file
  await p.setInputFiles('[data-testid="imp-file"]', good);
  await p.click('[data-testid="imp-check"]');
  await p.waitForSelector('[data-testid="imp-summary"]', { timeout: 60000 });
  const num = async (k) => Number((await T(p, `imp-sum-${k}`).locator("p").first().innerText()).trim());
  check("preview: 5 rows, 2 ready, 2 errors, 1 duplicate", (await num("total")) === 5 && (await num("ready")) === 2 && (await num("errors")) === 2 && (await num("duplicates")) === 1);
  check("preview: error reason is readable (no raw keys)", /missing|invalid/i.test(await T(p, "imp-row-4").innerText()) && !RAW.test(await p.locator("body").innerText()));
  check("preview: duplicate row says so", await p.locator('[data-testid="imp-row-5"][data-status="DUPLICATE"]').count() === 1);
  check("preview: capacity warning (group holds 1)", await T(p, "imp-over-preview").count() === 1);
  await T(p, "imp-tab-ERROR").click();
  check("error tab shows only error rows", (await p.locator('[data-testid^="imp-row-"]:visible').count()) === 2);
  const [edl] = await Promise.all([p.waitForEvent("download"), T(p, "imp-errors").click()]);
  const ef = path.join(tmp, "errors.xlsx"); await edl.saveAs(ef);
  const ewb = new ExcelJS.Workbook(); await ewb.xlsx.readFile(ef);
  const ews = ewb.worksheets[0];
  check("errors file: original columns + reason, 3 rows not imported", ews.rowCount === 4 && String(ews.getRow(1).getCell(14).value).length > 0 && String(ews.getRow(2).getCell(14).value).length > 0, String(ews.getRow(1).values));
  check("nothing was saved by the preview", (await db.user.count({ where: { phone: { in: PHONES } } })) === 0);

  // import
  await T(p, "imp-run").click();
  await p.locator("text=/Continue|Import/i").last().waitFor();
  const confirmText = await p.locator('[role="dialog"]').innerText();
  check("confirm dialog says how many are added / skipped", /2/.test(confirmText) && /3/.test(confirmText), confirmText.slice(0, 200));
  const [cdl] = await Promise.all([p.waitForEvent("download", { timeout: 120000 }), p.locator('[role="dialog"] button').last().click()]);
  const cf = path.join(tmp, "creds.xlsx"); await cdl.saveAs(cf);
  await p.waitForSelector('[data-testid="imp-done"]', { timeout: 60000 });
  check("done page shows the confidential warning and the capacity warning", await T(p, "imp-cred").count() === 1 && await T(p, "imp-over").count() === 1 && /confidential/i.test(await T(p, "imp-done").innerText()));
  const cwb = new ExcelJS.Workbook(); await cwb.xlsx.readFile(cf);
  const cws = cwb.worksheets[0];
  const pw1 = String(cws.getRow(3).getCell(3).value);
  check("passwords file: 2 students with passwords and the confidentiality notice", cws.rowCount === 4 && pw1.length >= 10 && /confidential/i.test(String(cws.getRow(1).getCell(1).value)));

  // database
  const a = await db.user.findUnique({ where: { phone: PHONES[0] }, include: { enrollments: true } });
  const b = await db.user.findUnique({ where: { phone: PHONES[1] }, include: { enrollments: true } });
  check("students exist with the forced password change", a?.role === "STUDENT" && a.mustChangePassword && b?.role === "STUDENT");
  check("group and own price are saved", a.enrollments[0]?.groupId === group.id && a.enrollments[0].monthlyFeeOverride === 450000 && b.enrollments[0].monthlyFeeOverride === null);
  check("one parent account for both children", (await db.user.count({ where: { phone: PHONES[4], role: "PARENT" } })) === 1 && (await db.parentStudent.count({ where: { parent: { phone: PHONES[4] }, status: "ACTIVE" } })) === 2);
  check("history and audit are saved", (await db.importBatch.count({ where: { fileName: "good.xlsx", created: 2, skipped: 3 } })) === 1 && (await db.auditLog.count({ where: { action: "import.students", actorId: admin.id } })) === 1);
  await db.importBatch.updateMany({ where: { fileName: "good.xlsx" }, data: { fileName: "imptest-good.xlsx" } });

  // the student can log in with the password from the file and must change it
  const SL = await browser.newContext();
  const sp = await SL.newPage();
  await sp.goto(`${BASE}/en/login`, { waitUntil: "networkidle" }); await sp.waitForTimeout(1200);
  await sp.fill("#identifier", PHONES[0]); await sp.fill("input[name=password]", pw1); await sp.click("button[type=submit]");
  await sp.waitForURL("**/set-password", { timeout: 60000 });
  check("a new student signs in with the temporary password and must change it", true);
  await SL.close();

  // list + history
  await go(p, "/en/admin/students?q=ImpTestKarimova");
  check("the imported student appears in the list", (await p.locator("body").innerText()).includes("ImpTestKarimova"));
  await go(p, "/en/admin/import");
  check("history lists the import", await p.locator('[data-testid^="imp-batch-"]').count() >= 1);
  await p.locator('[data-testid^="imp-batch-"] a').first().click();
  await p.waitForURL(/\/admin\/import\/.+/, { timeout: 30000 });
  await p.waitForSelector("tbody tr");
  check("import detail shows every row", (await p.locator("tbody tr").count()) === 5);

  // mobile layout
  const mob = await browser.newContext({ viewport: { width: 390, height: 800 } });
  const mp = await mob.newPage();
  await mp.goto(`${BASE}/en/login`, { waitUntil: "networkidle" }); await mp.waitForTimeout(1200);
  await mp.fill("#identifier", admin.phone); await mp.fill("input[name=password]", PW); await mp.click("button[type=submit]");
  await mp.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 120000 });
  await go(mp, "/en/admin/import");
  check("mobile: no horizontal page scroll", await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await mob.close();

  await browser.close();
  await cleanup();
  fs.rmSync(tmp, { recursive: true, force: true });
  await db.$disconnect();
  console.log(`\n${pass} passed, ${fail} failed`);
  if (problems.length) { console.log(problems.join("\n")); process.exit(1); }
})().catch(async (e) => { console.error(e); try { await cleanup(); } catch { /* ignore */ } fs.rmSync(tmp, { recursive: true, force: true }); process.exit(1); });
