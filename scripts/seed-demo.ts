/* DEMO data only: fake teachers, groups, students and enrollments for trying the platform.
 * Refuses to run in production. Password comes from DEMO_SEED_PASSWORD (never hardcoded, never printed).
 *   pnpm db:seed:demo            create demo data (skips if it already exists)
 *   pnpm db:seed:demo -- --reset remove the demo data first, then create it again
 * Demo accounts use e-mail addresses ending in @demo.invalid so they are easy to find and remove. */
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { normalizeSearch } from "../src/lib/search";
import { dateKeyToUtc, localDateKey } from "../src/lib/schedule";

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to seed demo data: NODE_ENV=production.");
  process.exit(1);
}
const password = process.env.DEMO_SEED_PASSWORD ?? "";
if (password.length < 8) {
  console.error("Set DEMO_SEED_PASSWORD (at least 8 characters) in .env first.");
  process.exit(1);
}

const db = new PrismaClient();
const DOMAIN = "@demo.invalid";

const TEACHERS = [
  { name: "Dilnoza Karimova", bio: "IELTS examiner, 8 years of teaching experience." },
  { name: "Aziz Rahimov", bio: "Loves speaking clubs and grammar games." },
  { name: "Madina Yusupova", bio: "Kids and teens, patient and cheerful." },
  { name: "Jasur Tursunov", bio: "Business English and exam preparation." },
];
const FIRST = ["Aziza", "Javohir", "Madina", "Sardor", "Nilufar", "Bekzod", "Gulnora", "Otabek", "Zarina", "Shohruh", "Malika", "Dilshod", "Sevara", "Anvar", "Kamola", "Rustam", "Laylo", "Timur", "Mohira", "Eldor", "Sabina", "Jahongir", "Feruza", "Umid"];
const LAST = ["Karimov", "Rahimov", "Yusupov", "Tursunov", "Abdullayev", "Nazarov", "Ismoilov", "Saidov", "Mirzayev", "Ergashev", "Hamidov", "Qodirov"];

const wd = (days: number[], startTime: string, endTime: string) => days.map((weekday) => ({ weekday, startTime, endTime }));
// weekday: 0 = Sunday ... 6 = Saturday
const GROUPS = [
  { name: "Kids A1 morning", level: "A1", t: 2, room: "Room 1", cap: 12, fee: 400000, status: "ACTIVE", slots: wd([1, 3, 5], "09:00", "10:30") },
  { name: "Elementary A2", level: "A2", t: 2, room: "Room 1", cap: 12, fee: 450000, status: "ACTIVE", slots: wd([1, 3, 5], "11:00", "12:30") },
  { name: "Pre-Intermediate B1", level: "B1", t: 1, room: "Room 2", cap: 14, fee: 500000, status: "ACTIVE", slots: wd([2, 4, 6], "09:00", "10:30") },
  { name: "Upper-Intermediate B2 evening", level: "B2", t: 1, room: "Room 2", cap: 14, fee: 550000, status: "ACTIVE", slots: wd([2, 4], "18:00", "19:30") },
  { name: "IELTS 6.5", level: "B2", t: 0, room: "Room 3", cap: 10, fee: 700000, status: "ACTIVE", slots: wd([1, 3], "16:00", "17:30") },
  { name: "Advanced C1", level: "C1", t: 0, room: "Room 3", cap: 10, fee: 750000, status: "ACTIVE", slots: wd([2, 4], "16:00", "17:30") },
  { name: "Beginners A1 evening", level: "A1", t: 3, room: "Room 1", cap: 15, fee: 400000, status: "ACTIVE", slots: wd([1, 3, 5], "18:00", "19:30") },
  { name: "Speaking club", level: "B1", t: 3, room: "Room 4", cap: 15, fee: 300000, status: "PLANNED", slots: wd([6], "11:00", "12:30") },
];

async function reset() {
  const demo = await db.user.findMany({ where: { email: { endsWith: DOMAIN } }, select: { id: true } });
  const ids = demo.map((u) => u.id);
  if (!ids.length) return;
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  // homework: work by or graded by demo users, then tasks they created (everything else goes with the group below)
  await db.submission.deleteMany({ where: { OR: [{ studentId: { in: ids } }, { gradedById: { in: ids } }] } });
  await db.assignment.deleteMany({ where: { createdById: { in: ids } } });
  await db.group.deleteMany({ where: { teacherId: { in: ids } } }); // cascades schedule + enrollments
  await db.user.deleteMany({ where: { id: { in: ids } } }); // cascades remaining enrollments
  console.log(`Removed ${ids.length} demo users and their groups.`);
}

/** Homework in different states, in one active group of every teacher: open, overdue, closed, graded, late, returned, unreviewed and a draft. Direct inserts: no notifications, no XP. */
async function seedHomework(open: { id: string; name: string; teacherId: string | null }[], _teachers: unknown[], students: { id: string }[]) {
  const DAY = 86_400_000, now = Date.now(), at = (days: number, hour = 18) => { const d = new Date(now + days * DAY); d.setUTCHours(hour, 0, 0, 0); return d; }; // 18:00 UTC = 23:00 Tashkent
  let tasks = 0, works = 0;
  const seen = new Set<string>(); // one group per teacher, so every demo teacher has homework to look at
  for (const g of open.filter((x) => x.teacherId && !seen.has(x.teacherId) && !!seen.add(x.teacherId))) {
    if (!g.teacherId) continue;
    const members = (await db.enrollment.findMany({ where: { groupId: g.id, status: "ACTIVE" }, select: { studentId: true }, orderBy: { joinedAt: "asc" } })).map((m) => m.studentId);
    const mk = (title: string, description: string, o: { due: Date | null; status?: string; maxScore?: number; allowLate?: boolean }) =>
      db.assignment.create({ data: { title, description, groupId: g.id, createdById: g.teacherId!, dueAt: o.due, maxScore: o.maxScore ?? 20, status: o.status ?? "PUBLISHED", allowLate: o.allowLate ?? true, publishedAt: o.status === "DRAFT" ? null : at(-10), closedAt: o.status === "CLOSED" ? at(-1) : null, searchText: normalizeSearch(title) } });
    const send = async (assignmentId: string, studentId: string, o: { status: string; late?: boolean; score?: number; feedback?: string; text: string; gradedById?: string }) => {
      const submittedAt = at(o.late ? -1 : -2, 9);
      await db.submission.create({ data: { assignmentId, studentId, textAnswer: o.text, status: o.status, isLate: !!o.late, firstSubmittedAt: submittedAt, submittedAt, score: o.score ?? null, feedback: o.feedback ?? "", gradedAt: o.status === "GRADED" ? at(-1, 12) : null, gradedById: o.status === "GRADED" ? g.teacherId : null, returnedAt: o.status === "RETURNED" ? at(-1, 12) : null } });
      await db.submissionRevision.create({ data: { submission: { connect: { assignmentId_studentId: { assignmentId, studentId } } }, revisionNo: 1, textAnswer: o.text, fileCount: 0, isLate: !!o.late, submittedAt } });
      works++;
    };
    const [m0, m1, m2, m3, m4] = members;
    // 1. due soon, nobody has handed it in yet
    await mk("Unit 5 vocabulary: write 10 sentences", "Use ten new words from Unit 5 in your own sentences.", { due: at(2) }); tasks++;
    // 2. overdue, still open for late work, one unreviewed answer
    const overdue = await mk("Reading: short story summary", "Read the story and summarise it in 5-7 sentences.", { due: at(-1, 6) }); tasks++;
    if (m0) await send(overdue.id, m0, { status: "LATE", late: true, text: "The story is about a boy who finds a lost dog and returns it to its owner." });
    // 3. graded on time, one unreviewed, one late and graded, one returned for rework
    const graded = await mk("Grammar: present perfect exercises", "Complete exercises 1-3 on page 42.", { due: at(-4, 6), maxScore: 20 }); tasks++;
    if (m0) await send(graded.id, m0, { status: "GRADED", score: 18, feedback: "Very good. Check the second sentence.", text: "Done: 1) has been 2) have seen 3) hasn't finished" });
    if (m1) await send(graded.id, m1, { status: "SUBMITTED", text: "I finished all three exercises." });
    if (m2) await send(graded.id, m2, { status: "GRADED", late: true, score: 12, feedback: "Late, but correct. Please hand in on time.", text: "Exercises 1-3 are finished." });
    if (m3) await send(graded.id, m3, { status: "RETURNED", feedback: "Please write full sentences and send it again.", text: "yes no yes" });
    void m4;
    // 4. closed, nobody can send any more
    await mk("Listening: unit 3 dialogue", "Listen and answer the questions.", { due: at(-12, 6), status: "CLOSED" }); tasks++;
    // 5. a draft the teacher has not published yet
    await mk("Writing: my weekend (draft)", "Write about your last weekend, 80-100 words.", { due: at(7), status: "DRAFT" }); tasks++;
  }
  void students;
  console.log(`Demo homework created: ${tasks} tasks, ${works} submissions.`);
}

/** Parents: one father with TWO children (siblings), and the first of those children also has a MOTHER (a student with two parents). Active links, no password change needed. */
async function seedParents(base: { passwordHash: string; onboardingCompletedAt: Date }, students: { id: string; fullName: string }[]) {
  const mk = (i: number, name: string, phone: string) => db.user.create({ data: { ...base, role: "PARENT", fullName: name, nameSearch: normalizeSearch(name), phone, email: `parent${i}${DOMAIN}`, preferredLocale: "uz" } });
  const [a, b] = students;
  if (!a || !b) return 0;
  const father = await mk(1, `${a.fullName.split(" ")[1] ?? "Karimov"} Akbar`, "+998777900001");
  const mother = await mk(2, `${a.fullName.split(" ")[1] ?? "Karimov"} Dilfuza`, "+998777900002");
  await db.parentStudent.createMany({ data: [
    { parentId: father.id, studentId: a.id, relation: "FATHER" }, { parentId: father.id, studentId: b.id, relation: "FATHER" },
    { parentId: mother.id, studentId: a.id, relation: "MOTHER" },
  ] });
  await db.user.updateMany({ where: { id: { in: [a.id, b.id] }, guardianPhone: null }, data: { guardianPhone: "+998777900001" } });
  return 2;
}

async function main() {
  if (process.argv.includes("--reset")) await reset();
  if (await db.user.findFirst({ where: { email: { endsWith: DOMAIN } }, select: { id: true } })) {
    console.log("Demo data already exists. Use --reset to recreate it.");
    return;
  }
  const passwordHash = await bcrypt.hash(password, 12);
  const base = { passwordHash, onboardingCompletedAt: new Date() };

  const teachers = [];
  for (const [i, t] of TEACHERS.entries()) {
    teachers.push(await db.user.create({
      data: { ...base, role: "TEACHER", fullName: t.name, nameSearch: normalizeSearch(t.name), phone: `+99877700000${i + 1}`, email: `teacher${i + 1}${DOMAIN}`, bio: t.bio },
    }));
  }
  const start = dateKeyToUtc(localDateKey(new Date(Date.now() - 30 * 86_400_000)));
  const groups = [];
  for (const g of GROUPS) {
    groups.push(await db.group.create({
      data: { name: g.name, level: g.level, teacherId: teachers[g.t]!.id, room: g.room, capacity: g.cap, monthlyFee: g.fee, startDate: start, status: g.status, schedule: { create: g.slots } },
    }));
  }

  const students = [];
  for (let i = 0; i < 60; i++) {
    const name = `${FIRST[i % FIRST.length]} ${LAST[(i * 7) % LAST.length]}`;
    students.push(await db.user.create({
      data: {
        ...base, role: "STUDENT", fullName: name, nameSearch: normalizeSearch(name), phone: `+998777${String(100000 + i * 37).slice(0, 6)}`.slice(0, 13),
        email: `student${i + 1}${DOMAIN}`, dateOfBirth: new Date(Date.UTC(2004 + (i % 12), i % 12, 1 + (i % 27))),
        gender: i % 2 ? "FEMALE" : "MALE", district: "Baxmal",
      },
    }));
  }
  // ~50 students get a group (fill groups roughly evenly, never above capacity); the rest stay "no group yet"
  const open = groups.filter((_, i) => GROUPS[i]!.status === "ACTIVE");
  let enrolled = 0;
  for (const [i, s] of students.slice(0, 50).entries()) {
    const gi = i % open.length;
    const g = open[gi]!;
    const spec = GROUPS.find((x) => x.name === g.name)!;
    const count = await db.enrollment.count({ where: { groupId: g.id } });
    if (count >= spec.cap) continue;
    await db.enrollment.create({ data: { studentId: s.id, groupId: g.id, joinedAt: new Date(Date.now() - (i % 20) * 86_400_000) } });
    enrolled++;
  }
  await seedHomework(open, teachers, students);
  const parents = await seedParents(base, students);
  console.log(`Demo parents: ${parents}. `);
  console.log(`Demo data created: ${teachers.length} teachers, ${groups.length} groups, ${students.length} students (${enrolled} enrolled). All demo accounts use DEMO_SEED_PASSWORD.`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); }).finally(() => db.$disconnect());
