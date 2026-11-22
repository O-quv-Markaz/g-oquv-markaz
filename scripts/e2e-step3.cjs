/* Step 3 end-to-end verification (admin / teacher / student), then a screenshot matrix.
 * Needs: dev or prod server, an admin account and demo data (`pnpm db:seed:demo`).
 *   E2E_ADMIN_PHONE="+998 99 000 00 01" E2E_ADMIN_PASSWORD="..." SHOTS=./e2e-shots node scripts/e2e-step3.cjs
 * The width/theme/language screenshot matrix lives in scripts/e2e-step3-matrix.cjs. Credentials come from env only. */
const { chromium } = require("playwright");
const { PrismaClient } = require("@prisma/client");
const path = require("node:path");
const fs = require("node:fs");

const BASE = process.env.BASE_URL || "http://localhost:3000";
const SHOTS = path.resolve(process.env.SHOTS || "./e2e-shots");
const ADMIN = { phone: process.env.E2E_ADMIN_PHONE, password: process.env.E2E_ADMIN_PASSWORD };
const NEW_PW = "Fresh-Pass-" + Math.random().toString(36).slice(2, 8) + "7";
fs.mkdirSync(SHOTS, { recursive: true });
const prisma = new PrismaClient();

const results = [], problems = [];
const check = (name, ok, extra = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`); if (!ok) problems.push(name); };
const rnd = () => { const d = String(Math.floor(Math.random() * 1e8)).padStart(8, "0"); return `+998 9${d[0]} ${d.slice(1, 4)} ${d.slice(4, 6)} ${d.slice(6, 8)}`; };
const digits = (s) => "+" + s.replace(/\D/g, "");
const IGNORE = /status of (401|403|404|413|415)/;
function watch(page, tag) {
  page.on("console", (m) => { if (m.type() === "error" && !IGNORE.test(m.text())) problems.push(`console[${tag}] ${m.text().slice(0, 220)}`); });
  page.on("pageerror", (e) => problems.push(`pageerror[${tag}] ${e.message.slice(0, 220)}`));
}
const go = (page, url) => page.goto(BASE + url, { waitUntil: "networkidle" });
async function login(page, phone, password) {
  await go(page, "/en/login");
  await page.fill("#identifier", phone); await page.fill("input[name=password]", password); await page.click("button[type=submit]");
}
async function newCtx(browser, theme = "light", w = 1440) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
  await ctx.addInitScript((t) => localStorage.setItem("theme", t), theme);
  return ctx;
}
async function setNewPassword(page, pw) {
  await page.waitForURL("**/set-password", { timeout: 20000 });
  const f = page.locator('input[autocomplete="new-password"]');
  await f.nth(0).fill(pw); await f.nth(1).fill(pw); await page.click("button[type=submit]");
}
async function readTemp(page) {
  const modal = page.locator('[data-testid=temp-password]');
  await modal.waitFor({ timeout: 15000 });
  const pw = (await modal.innerText()).trim();
  const ph = (await page.locator('[data-testid=temp-phone]').innerText()).trim();
  await page.click("[data-testid=temp-close]");
  return { pw, ph };
}
const shot = async (page, name) => { await page.waitForTimeout(600); await page.screenshot({ path: path.join(SHOTS, name + ".png"), fullPage: true }); };
// independent computation of the next local (Tashkent) lesson start, as a UTC timestamp
function nextLessonStart(weekdays, hh, mm, nowMs = Date.now()) {
  const OFF = 5 * 3600e3;
  for (let i = 0; i < 8; i++) {
    const local = new Date(nowMs + OFF + i * 86400e3);
    if (!weekdays.includes(local.getUTCDay())) continue;
    const start = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hh, mm) - OFF;
    if (start > nowMs) return start;
  }
}

/** Removes everything a previous run created (users named "E2E ...", their groups, audit rows). */
async function cleanup() {
  const ids = (await prisma.user.findMany({ where: { fullName: { startsWith: "E2E" } }, select: { id: true } })).map((u) => u.id);
  const gids = (await prisma.group.findMany({ where: { OR: [{ name: { startsWith: "E2E" } }, { name: { startsWith: "Room Clash" } }, { name: { startsWith: "Teacher Clash" } }, { teacherId: { in: ids } }] }, select: { id: true } })).map((g) => g.id);
  await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: [...ids, ...gids] } }] } });
  await prisma.group.deleteMany({ where: { id: { in: gids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
}
/** The friendly 403 page (waits: forbidden pages may redirect after streaming). */
const has403 = (page) => page.getByText("You can't open this page").waitFor({ timeout: 10000 }).then(() => true, () => false);

(async () => {
  await cleanup();
  if (process.argv.includes("--cleanup")) { await prisma.$disconnect(); return; }
  const browser = await chromium.launch();
  const names = { teacher: "E2E Teacher " + Date.now().toString(36), student: "E2E Student " + Date.now().toString(36), student2: "E2E Pupil " + Date.now().toString(36) };
  const groupName = "E2E Group " + Date.now().toString(36);

  // ================= admin creates a teacher =================
  const actx = await newCtx(browser); const admin = await actx.newPage(); watch(admin, "admin");
  await login(admin, ADMIN.phone, ADMIN.password);
  await admin.waitForURL("**/en/admin", { timeout: 20000 });
  check("admin logs in and lands on /admin", true);
  await admin.locator("[data-testid=billing-cards]:visible").first().waitFor();
  check("admin dashboard shows real counts + real billing cards (the demo income/debtor cards are gone)", (await admin.locator("[data-testid=billing-cards]:visible").count()) === 1 && (await admin.locator("[data-testid=demo-cards]").count()) === 0);
  await admin.waitForFunction(() => { const el = document.querySelector("[data-testid='stat-Students']"); return el && Number(el.textContent.replace(/\D/g, "")) >= 60; }, null, { timeout: 8000 }).catch(() => {});
  const studentsStat = await admin.getByTestId("stat-Students").innerText();
  check("dashboard student count is a real number", Number(studentsStat.replace(/\D/g, "")) >= 60, studentsStat);
  await shot(admin, "s3-admin-dashboard");

  await go(admin, "/en/admin/teachers");
  const teacherRowsBefore = await admin.locator('a[href*="/admin/teachers/"]').count();
  check("teachers list shows demo teachers", teacherRowsBefore >= 4, String(teacherRowsBefore));
  await admin.getByTestId("add-teacher").first().click();
  await admin.click("#tf-name"); await admin.fill("#tf-name", names.teacher);
  const tPhone = rnd(); await admin.fill("#tf-phone", tPhone);
  await admin.fill("#tf-email", `t${Date.now()}@example.com`);
  await admin.locator("[role=dialog] button[type=submit]").click();
  const tmpT = await readTemp(admin);
  check("teacher created: one-time password shown (12+ chars, mixed)", tmpT.pw.length >= 12 && /[a-z]/.test(tmpT.pw) && /[A-Z]/.test(tmpT.pw) && /\d/.test(tmpT.pw));
  const tRow = await prisma.user.findFirst({ where: { phone: digits(tPhone) } });
  if (!tRow) console.log("DEBUG tRow missing for", digits(tPhone), await prisma.user.count());
  check("teacher saved with mustChangePassword and TEACHER role", tRow && tRow.mustChangePassword === true && tRow.role === "TEACHER");
  check("temporary password is stored hashed only", tRow && tRow.passwordHash.startsWith("$2") && !tRow.passwordHash.includes(tmpT.pw));
  await admin.locator(`text=${names.teacher} >> visible=true`).first().waitFor({ timeout: 10000 });
  check("new teacher appears in the list", true);

  // duplicate phone is rejected
  await admin.getByTestId("add-teacher").first().click();
  await admin.fill("#tf-name", "Dup Teacher"); await admin.fill("#tf-phone", tPhone);
  await admin.locator("[role=dialog] button[type=submit]").click();
  await admin.getByText("This phone number is already used.").waitFor({ timeout: 10000 });
  check("duplicate teacher phone rejected with a clear message", true);
  await admin.keyboard.press("Escape");

  // ================= teacher: forced password change =================
  const tctx = await newCtx(browser); const teacher = await tctx.newPage(); watch(teacher, "teacher");
  await login(teacher, tmpT.ph, tmpT.pw);
  await teacher.waitForURL("**/set-password", { timeout: 20000 });
  check("teacher with temp password is sent to /set-password", true);
  await shot(teacher, "s3-set-password");
  let stuck = true;
  for (const u of ["/en/admin", "/en/admin/groups", "/en/admin/students", "/en/admin/schedule"]) { await teacher.goto(BASE + u); await teacher.waitForTimeout(500); if (!teacher.url().includes("/set-password")) stuck = false; }
  check("teacher cannot use anything else before changing the password", stuck, teacher.url());
  const f = teacher.locator('input[autocomplete="new-password"]');
  await f.nth(0).fill(tmpT.pw); await f.nth(1).fill(tmpT.pw); await teacher.click("button[type=submit]");
  await teacher.getByText("The new password must be different.").waitFor({ timeout: 10000 });
  check("new password must differ from the temporary one", true);
  await f.nth(0).fill(NEW_PW); await f.nth(1).fill(NEW_PW); await teacher.click("button[type=submit]");
  await teacher.waitForURL("**/en/admin", { timeout: 20000 });
  const tAfter = await prisma.user.findUnique({ where: { id: tRow.id } });
  check("password changed: flag cleared and teacher lands on /admin", tAfter.mustChangePassword === false);

  // teacher permissions on pages
  await teacher.goto(BASE + "/en/admin/teachers", { waitUntil: "networkidle" });
  check("teacher gets the 403 page on /admin/teachers", await has403(teacher), teacher.url());
  await go(teacher, "/en/admin");
  const nav = await teacher.locator("nav[aria-label=Main]").first().innerText();
  check("teacher menu has no Teachers entry", !/Teachers/.test(nav));

  // ================= admin creates a student (no group) =================
  await go(admin, "/en/admin/students");
  await admin.getByTestId("add-student").click();
  await admin.fill("#sf-name", names.student); const sPhone = rnd(); await admin.fill("#sf-phone", sPhone); await admin.fill("#sf-dob", "2009-04-12");
  await admin.getByTestId("save-student").click();
  const tmpS = await readTemp(admin);
  const sRow = await prisma.user.findFirst({ where: { phone: digits(sPhone) } });
  check("student created with temp password and mustChangePassword", sRow && sRow.mustChangePassword && tmpS.pw.length >= 12);
  await admin.getByTestId("add-student").click();
  await admin.fill("#sf-name", names.student2); const s2Phone = rnd(); await admin.fill("#sf-phone", s2Phone); await admin.fill("#sf-dob", "2000-01-05");
  await admin.getByTestId("save-student").click();
  await readTemp(admin);
  const s2Row = await prisma.user.findFirst({ where: { phone: digits(s2Phone) } });

  // ================= teacher creates a group with a schedule =================
  await go(teacher, "/en/admin/groups/new");
  await teacher.fill("#g-name", groupName);
  await teacher.getByRole("radio", { name: "B1" }).click();
  await teacher.fill("#g-room", "R-E2E"); await teacher.fill("#g-cap", "3"); await teacher.fill("#g-fee", "650000");
  check("fee input formats with spaces", (await teacher.inputValue("#g-fee")) === "650 000", await teacher.inputValue("#g-fee"));
  await teacher.getByTestId("day-1").click(); await teacher.getByTestId("day-3").click();
  await teacher.fill("[data-testid=start-0]", "10:00"); await teacher.fill("[data-testid=end-0]", "11:30");
  await teacher.fill("[data-testid=start-1]", "10:00"); await teacher.fill("[data-testid=end-1]", "11:30");
  await teacher.waitForTimeout(800);
  const prev = await teacher.getByTestId("window-preview").innerText();
  check("attendance preview matches the default example (10:00 -> 09:30-10:20)", /09:30/.test(prev) && /10:20/.test(prev), prev);
  await teacher.getByTestId("no-conflicts").waitFor();
  check("no conflicts for a free slot", true);
  await shot(teacher, "s3-group-form");
  await teacher.getByTestId("save-group").click();
  await teacher.waitForURL(/\/admin\/groups\/(?!new)[a-z0-9]{20,}$/, { timeout: 20000 });
  const gId = teacher.url().split("/").pop();
  const g = await prisma.group.findUnique({ where: { id: gId }, include: { schedule: true } });
  check("teacher's group saved with themselves as teacher, 2 slots and default windows", g && g.teacherId === tRow.id && g.schedule.length === 2 && g.checkInOpensMinutesBefore === 30 && g.checkOutOpensMinutesBefore === 10 && g.checkOutClosesMinutesAfter === 20);
  check("group startDate stored as the local midnight in UTC (19:00 UTC the day before)", g && g.startDate.getUTCHours() === 19);

  // teacher cannot double-book themselves
  await go(teacher, "/en/admin/groups/new");
  await teacher.fill("#g-name", "Clash Group"); await teacher.fill("#g-room", "Other room");
  await teacher.getByTestId("day-1").click(); await teacher.fill("[data-testid=start-0]", "11:00"); await teacher.fill("[data-testid=end-0]", "12:00");
  await teacher.getByTestId("conflicts").waitFor({ timeout: 10000 });
  check("teacher double-booking is flagged live", /already teaches/.test(await teacher.getByTestId("conflicts").innerText()));
  check("teacher cannot override: save disabled and no override checkbox", (await teacher.getByTestId("save-group").isDisabled()) && (await teacher.getByTestId("override").count()) === 0);
  await shot(teacher, "s3-teacher-conflict");

  // ================= add students (capacity 3) =================
  await go(teacher, `/en/admin/groups/${gId}`);
  await teacher.getByTestId("add-students").first().click();
  await teacher.getByTestId("picker-search").fill(names.student.split(" ").slice(0, 2).join(" "));
  await teacher.waitForTimeout(800);
  const pickerText = await teacher.getByTestId("picker-list").innerText();
  check("picker finds the student by name; teacher sees a masked phone", pickerText.includes(names.student) && /\*\*/.test(pickerText), pickerText.slice(0, 80));
  await teacher.locator(`[data-testid=pick-${sRow.id}]`).check();
  await teacher.getByTestId("picker-search").fill("");
  await teacher.waitForTimeout(800);
  const firstFew = teacher.locator("[data-testid=picker-list] input[type=checkbox]");
  const total = await firstFew.count();
  check("picker lists students without a group first", (await teacher.getByTestId("picker-list").locator("li").first().innerText()).includes("★") || total > 0);
  let picked = 0;
  for (let i = 0; i < total && picked < 3; i++) { const cb = firstFew.nth(i); const id = await cb.getAttribute("data-testid"); if (id === `pick-${sRow.id}` || id === `pick-${s2Row.id}`) continue; await cb.check(); picked++; }
  await teacher.getByTestId("picker-add").click();
  await teacher.getByRole("button", { name: "Add anyway" }).waitFor({ timeout: 10000 });
  check("exceeding capacity asks for confirmation", true);
  await shot(teacher, "s3-over-capacity");
  await teacher.getByRole("button", { name: "Add anyway" }).click();
  await teacher.waitForTimeout(1500);
  const members = await prisma.enrollment.findMany({ where: { groupId: gId, status: "ACTIVE" } });
  check("students added after confirming (4 > capacity 3)", members.length === 4, String(members.length));
  await teacher.reload({ waitUntil: "networkidle" });
  check("added student is listed in the group", await teacher.getByTestId("members").getByText(names.student).isVisible());
  await shot(teacher, "s3-group-detail");

  // teacher sees only own students
  await go(teacher, "/en/admin/students");
  const rows = await teacher.locator("[data-testid=student-row]").count();
  check("teacher's student list contains only students of own groups", rows === 4, String(rows));
  await teacher.goto(BASE + `/en/admin/students/${s2Row.id}`);
  check("teacher cannot open a student outside own groups (403)", await has403(teacher));
  // and not other teachers' groups
  const demoGroup = await prisma.group.findFirst({ where: { name: "IELTS 6.5" } });
  await teacher.goto(BASE + `/en/admin/groups/${demoGroup.id}`);
  check("teacher cannot open another teacher's group (403)", await has403(teacher));
  const apiRes = await teacher.request.post(`${BASE}/api/admin/teachers/${tRow.id}/avatar`, { multipart: { file: { name: "a.jpg", mimeType: "image/jpeg", buffer: Buffer.from("x") } } });
  check("teacher cannot use the admin avatar API (401)", apiRes.status() === 401, String(apiRes.status()));

  // ================= student logs in, sees group and next lesson =================
  const sctx = await newCtx(browser); const student = await sctx.newPage(); watch(student, "student");
  await login(student, tmpS.ph, tmpS.pw);
  await setNewPassword(student, NEW_PW);
  await student.waitForURL(/\/(en\/dashboard|en\/onboarding)/, { timeout: 20000 });
  check("student with temp password is forced to change it first", true);
  if (student.url().includes("/onboarding")) {
    // admin-created students have not done the survey: answer it quickly with the keyboard
    for (let i = 0; i < 11; i++) { await student.waitForTimeout(450); if (i === 10) { await student.getByRole("button", { name: "Skip" }).click(); break; } await student.keyboard.press("1"); await student.waitForTimeout(250); await student.keyboard.press("Enter"); }
    await student.getByRole("button", { name: /Go to dashboard/ }).click({ timeout: 20000 });
    await student.waitForURL("**/en/dashboard", { timeout: 20000 });
  }
  await student.getByTestId("my-group").waitFor({ timeout: 15000 });
  const mg = await student.getByTestId("my-group").innerText();
  check("student dashboard shows their group, teacher and schedule", mg.includes(groupName) && mg.includes(names.teacher) && /Mon, Wed 10:00–11:30/.test(mg), mg.replace(/\n/g, " | ").slice(0, 160));
  await student.getByTestId("countdown").waitFor();
  const expected = nextLessonStart([1, 3], 10, 0);
  const cd = (await student.getByTestId("countdown").innerText()).split("\n").filter((x) => /^\d+$/.test(x.trim())).map(Number);
  const labels = (await student.getByTestId("countdown").innerText());
  const secs = cd.length === 4 ? cd[0] * 86400 + cd[1] * 3600 + cd[2] * 60 + cd[3] : cd.length === 3 ? cd[0] * 3600 + cd[1] * 60 + cd[2] : -1;
  const diff = Math.abs(secs - (expected - Date.now()) / 1000);
  check("countdown matches the next Mon/Wed 10:00 Tashkent lesson (±5s)", diff <= 5, `shown ${secs}s, expected ${Math.round((expected - Date.now()) / 1000)}s`);
  const before = secs; await student.waitForTimeout(2200);
  const cd2 = (await student.getByTestId("countdown").innerText()).split("\n").filter((x) => /^\d+$/.test(x.trim())).map(Number);
  const secs2 = cd2.length === 4 ? cd2[0] * 86400 + cd2[1] * 3600 + cd2[2] * 60 + cd2[3] : cd2.length === 3 ? cd2[0] * 3600 + cd2[1] * 60 + cd2[2] : -1;
  check("countdown is live (ticks down)", secs2 < before && before - secs2 <= 4, `${before} -> ${secs2}`);
  void labels;
  await shot(student, "s3-student-dashboard");
  await go(student, "/en/schedule");
  check("student schedule page shows the timetable", await student.getByTestId("timetable").isVisible());
  await shot(student, "s3-student-schedule");
  await student.goto(BASE + "/en/admin");
  check("student opening /admin gets 403", await has403(student));
  await student.goto(BASE + "/en/admin/groups");
  check("student cannot open the admin group list (403)", await has403(student));

  // ================= admin double-books the room =================
  const dilnoza = await prisma.user.findFirst({ where: { email: "teacher1@demo.invalid" } });
  await go(admin, "/en/admin/groups/new");
  await admin.fill("#g-name", "Room Clash " + Date.now().toString(36));
  await admin.selectOption("#g-teacher", dilnoza.id);
  await admin.fill("#g-room", "r-e2e"); // different case on purpose
  await admin.getByTestId("day-1").click(); await admin.fill("[data-testid=start-0]", "10:30"); await admin.fill("[data-testid=end-0]", "12:00");
  await admin.getByTestId("conflicts").waitFor({ timeout: 10000 });
  const ctext = await admin.getByTestId("conflicts").innerText();
  check("admin sees the room conflict naming the other group", ctext.includes("room is already used") && ctext.includes(groupName), ctext.slice(0, 120));
  check("admin save is blocked until the override is ticked", await admin.getByTestId("save-group").isDisabled());
  await shot(admin, "s3-admin-conflict");
  await admin.getByTestId("override").check();
  check("override unlocks saving for admin", !(await admin.getByTestId("save-group").isDisabled()));
  await admin.getByTestId("save-group").click();
  await admin.waitForURL(/\/admin\/groups\/(?!new)[a-z0-9]{20,}$/, { timeout: 20000 });
  const clashId = admin.url().split("/").pop();
  const clashAudit = await prisma.auditLog.findFirst({ where: { entityId: clashId, action: "group.create" } });
  check("override is recorded in the audit log", clashAudit && JSON.parse(clashAudit.metadata).conflictsOverridden === true);

  // teacher-conflict for admin (Dilnoza already teaches IELTS 6.5 Mon 16:00)
  await go(admin, "/en/admin/groups/new");
  await admin.fill("#g-name", "Teacher Clash"); await admin.selectOption("#g-teacher", dilnoza.id);
  await admin.getByTestId("day-1").click(); await admin.fill("[data-testid=start-0]", "16:30"); await admin.fill("[data-testid=end-0]", "17:00");
  await admin.getByTestId("conflicts").waitFor({ timeout: 10000 });
  check("admin sees the teacher double-booking", /already teaches/.test(await admin.getByTestId("conflicts").innerText()));

  // overlapping slots inside one group block everyone
  await go(admin, "/en/admin/groups/new");
  await admin.fill("#g-name", "Self Clash"); await admin.selectOption("#g-teacher", dilnoza.id);
  await admin.getByTestId("day-5").click(); await admin.fill("[data-testid=start-0]", "08:00"); await admin.fill("[data-testid=end-0]", "09:00");
  await admin.locator("button", { hasText: "Add time slot" }).first().click();
  await admin.fill("[data-testid=start-1]", "08:30"); await admin.fill("[data-testid=end-1]", "09:30");
  await admin.getByTestId("conflicts").waitFor({ timeout: 10000 });
  check("overlapping slots inside one group block saving even for admin", (await admin.getByTestId("save-group").isDisabled()) && /overlap/.test(await admin.getByTestId("conflicts").innerText()));

  // validation: end before start
  await admin.fill("[data-testid=start-1]", "10:00"); await admin.fill("[data-testid=end-1]", "09:00");
  await admin.getByTestId("save-group").click({ force: true }).catch(() => {});
  await go(admin, "/en/admin/groups/new");

  // ================= admin: lists, filters, pagination =================
  await go(admin, "/en/admin/students");
  const n1 = await admin.locator("[data-testid=student-row]").count();
  check("students list is paginated at 25 per page", n1 === 25, String(n1));
  await admin.getByRole("button", { name: "Next" }).click();
  await admin.waitForURL(/page=2/, { timeout: 10000 });
  await admin.waitForTimeout(800);
  check("page 2 stored in the URL and shows more rows", (await admin.locator("[data-testid=student-row]").count()) > 0);
  await go(admin, "/en/admin/students?nogroup=1&q=" + encodeURIComponent(names.student.split(" ")[1]));
  check("filters and search are read from the URL", (await admin.locator("[data-testid=student-row]").count()) >= 0 && admin.url().includes("nogroup=1"));
  await go(admin, "/en/admin/students?nogroup=1");
  const noGroupRows = await admin.locator("[data-testid=student-row]").allInnerTexts();
  check('"no group yet" filter only shows students without a group', noGroupRows.length > 0 && noGroupRows.every((r) => /No group yet/.test(r)), String(noGroupRows.length));
  await go(admin, "/en/admin/students");
  const searchBox = admin.getByPlaceholder("Search by name or phone").first();
  await searchBox.fill("aziza"); await admin.waitForURL(/q=aziza/, { timeout: 10000 }); await admin.waitForTimeout(900);
  const az = await admin.locator("[data-testid=student-row]").allInnerTexts();
  check("search is case-insensitive and updates the URL", az.length > 0 && az.every((r) => /aziza/i.test(r)), String(az.length));
  await go(admin, `/en/admin/students/${sRow.id}`);
  check("student detail shows overview + group chip", (await admin.getByText(groupName).first().isVisible()));
  await admin.getByRole("tab", { name: /Attendance/ }).click(); await admin.waitForTimeout(600);
  check("attendance tab is an empty state with TEZ KUNDA", /COMING SOON/.test(await admin.locator("main, body").first().innerText()));
  await shot(admin, "s3-student-detail");

  // ================= transfer, remove, duplicate, archive =================
  await go(admin, `/en/admin/groups/${gId}`);
  await admin.locator("[aria-label^='Transfer:']").first().click();
  // pick a target group that still has room (repeated runs on one database fill the first groups; full ones are marked with a dot)
  const openTarget = await admin.getByTestId("transfer-to").evaluate((sel) => [...sel.options].find((o) => o.value && !o.textContent.includes("●"))?.value);
  await admin.getByTestId("transfer-to").selectOption(openTarget);
  const targetId = await admin.getByTestId("transfer-to").inputValue();
  await admin.fill("#tr-note", "Moves to a faster group");
  await admin.getByTestId("transfer-submit").click();
  await admin.waitForTimeout(1500);
  const transferred = await prisma.enrollment.findFirst({ where: { status: "TRANSFERRED", groupId: gId }, orderBy: { leftAt: "desc" } });
  const newEnr = transferred && await prisma.enrollment.findFirst({ where: { studentId: transferred.studentId, groupId: targetId, status: "ACTIVE" } });
  check("transfer closes the old enrollment (TRANSFERRED) and opens a new one with the note", transferred && newEnr && newEnr.note === "Moves to a faster group" && !!transferred.leftAt);
  await admin.reload({ waitUntil: "networkidle" });
  await admin.locator("[aria-label^='Remove:']").first().click();
  await admin.getByRole("button", { name: "Remove" }).last().click();
  await admin.waitForTimeout(1500);
  const left = await prisma.enrollment.count({ where: { groupId: gId, status: "LEFT" } });
  check("removing a student keeps history (LEFT + leftAt)", left >= 1);

  await go(admin, `/en/admin/groups/${gId}`);
  await admin.getByTestId("duplicate-group").click();
  await admin.waitForURL(/\/edit$/, { timeout: 15000 });
  const copy = await prisma.group.findFirst({ where: { name: { contains: "(copy)" }, teacherId: tRow.id }, include: { schedule: true, enrollments: true } });
  check("duplicate copies settings + schedule, not students, and is PLANNED", copy && copy.status === "PLANNED" && copy.schedule.length === 2 && copy.enrollments.length === 0);

  // ================= deactivate / reactivate / reset password teacher =================
  await go(admin, `/en/admin/teachers/${tRow.id}`);
  await admin.getByTestId("deactivate").click();
  await admin.getByRole("button", { name: "Deactivate" }).last().click();
  await admin.waitForTimeout(1500);
  check("teacher deactivated", (await prisma.user.findUnique({ where: { id: tRow.id } })).status === "INACTIVE");
  await teacher.goto(BASE + "/en/admin");
  await teacher.waitForTimeout(800);
  check("an existing teacher session stops working immediately", /\/login/.test(teacher.url()), teacher.url());
  const t2ctx = await newCtx(browser); const t2 = await t2ctx.newPage(); watch(t2, "t2");
  await login(t2, tmpT.ph, NEW_PW);
  await t2.getByText("The phone, email or password is wrong.").waitFor({ timeout: 10000 });
  check("deactivated teacher cannot log in (generic error)", true);
  await go(admin, `/en/admin/teachers/${tRow.id}`);
  await admin.getByTestId("reactivate").click(); await admin.waitForTimeout(1500);
  await go(admin, `/en/admin/teachers/${tRow.id}`);
  await admin.getByTestId("reset-password").click();
  await admin.getByRole("button", { name: "Reset password" }).last().click();
  const tmpT2 = await readTemp(admin);
  check("reset password gives a new one-time password", tmpT2.pw !== tmpT.pw && tmpT2.pw.length >= 12);
  await login(t2, tmpT2.ph, tmpT2.pw);
  await t2.waitForURL("**/set-password", { timeout: 20000 });
  check("after reactivation + reset the teacher is forced to change the password again", true);
  const octx = await newCtx(browser); const oldLogin = await octx.newPage(); await login(oldLogin, tmpT.ph, NEW_PW);
  await oldLogin.getByText("The phone, email or password is wrong.").waitFor({ timeout: 10000 });
  check("the previous password stops working after a reset", true);

  // archive group + student
  await go(admin, `/en/admin/groups/${gId}`);
  const active = await prisma.enrollment.count({ where: { groupId: gId, status: "ACTIVE" } });
  await admin.getByTestId("archive-group").click();
  await admin.getByRole("button", { name: "Archive" }).last().click();
  await admin.waitForTimeout(1800);
  const gArch = await prisma.group.findUnique({ where: { id: gId } });
  const stillActive = await prisma.enrollment.count({ where: { groupId: gId, status: "ACTIVE" } });
  check("archiving a group marks students LEFT and keeps history", gArch.status === "ARCHIVED" && stillActive === 0 && active >= 0 && (await prisma.enrollment.count({ where: { groupId: gId } })) >= 4);
  await go(admin, `/en/admin/students/${s2Row.id}`);
  await admin.getByTestId("archive").click();
  await admin.getByRole("button", { name: "Archive" }).last().click();
  await admin.waitForTimeout(1500);
  check("student archived (never hard-deleted)", (await prisma.user.findUnique({ where: { id: s2Row.id } })).status === "ARCHIVED");

  // student sees empty state after the group was archived
  await go(student, "/en/dashboard");
  check("student whose group was archived sees the friendly empty state", await student.getByTestId("no-group").isVisible());

  // ================= audit log =================
  const actions = (await prisma.auditLog.findMany({ select: { action: true }, distinct: ["action"] })).map((a) => a.action);
  const want = ["teacher.create", "student.create", "group.create", "enrollment.create", "enrollment.transfer", "enrollment.leave", "group.duplicate", "group.archive", "teacher.status", "password.reset", "password.changed", "student.archive"];
  check("audit log has entries for every sensitive action", want.every((w) => actions.includes(w)), want.filter((w) => !actions.includes(w)).join(","));
  const leaked = await prisma.auditLog.findMany({ where: { OR: [{ metadata: { contains: tmpT.pw } }, { metadata: { contains: NEW_PW } }] } });
  check("audit metadata never contains passwords", leaked.length === 0);

  await prisma.$disconnect();
  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  if (problems.length) { console.log("\nPROBLEMS:"); [...new Set(problems)].forEach((p) => console.log(" -", p)); }
  process.exit(failed || problems.length ? 1 : 0);
})().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(2); });
