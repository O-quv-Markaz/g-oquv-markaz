import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import bcrypt from "bcryptjs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestSchema } from "../test/test-db";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), unstable_cache: (fn: unknown) => fn, revalidatePath: vi.fn() }));
const testDb = createTestSchema("botmenu");
const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), "botmenu-"));
process.env.DATABASE_URL = testDb.url; process.env.STORAGE_DIR = storageDir; delete process.env.TELEGRAM_BOT_TOKEN; delete process.env.APP_URL;

type Db = typeof import("./db")["db"];
let db: Db, Bot: typeof import("./telegram-bot"), Link: typeof import("./telegram-link"), Tx: typeof import("./bot-texts"), Tg: typeof import("./telegram"), Reset: typeof import("./password-reset");
const NOW = new Date("2027-04-05T08:00:00Z"); // Monday, 13:00 in Tashkent
let n = 0; const phone = () => `+99890980${String(++n).padStart(4, "0")}`;
const mk = (role: string, name: string, extra: Record<string, unknown> = {}) => db.user.create({ data: { role, fullName: name, nameSearch: name.toLowerCase(), phone: phone(), passwordHash: bcrypt.hashSync("OldPass1!", 4), ...extra } });
const who = (u: { id: string; role: string }) => ({ id: u.id, role: u.role });
let chatSeq = 700000; const nextChat = () => ++chatSeq;
const upd = (chat: number, p: Record<string, unknown>) => ({ message: { from: { id: chat, language_code: "uz" }, chat: { id: chat }, ...p } });
const say = (chat: number, text: string) => Bot.handleUpdate(upd(chat, { text }), NOW);
const press = (chat: number, data: string, mid = 55) => Bot.handleUpdate({ callback_query: { id: "cb", from: { id: chat }, data, message: { message_id: mid, chat: { id: chat } } } }, NOW);
const share = (chat: number, phoneNo: string, userId: number | undefined = chat, from = chat) => Bot.handleUpdate(upd(from, { chat: { id: chat }, contact: { phone_number: phoneNo.replace("+", ""), user_id: userId } }), NOW);
const sendPhoto = (chat: number, bytes: Buffer, id = `f${Math.random()}`) => { Tg.simulatedFiles.set(id, bytes); return Bot.handleUpdate(upd(chat, { photo: [{ file_id: `${id}-small` }, { file_id: id }] }), NOW); };
const texts = async (chat: number) => (await db.outbox.findMany({ where: { chatId: String(chat) }, orderBy: { createdAt: "asc" } })).map((o) => o.text);
const last = async (chat: number) => (await texts(chat)).at(-1) ?? "";
/** connects a user to a chat the quick way (the linking itself is tested separately) */
const connect = async (u: { id: string }, lang = "uz") => { const chat = nextChat(); await db.user.update({ where: { id: u.id }, data: { telegramChatId: String(chat), telegramLang: lang } }); await db.telegramChat.upsert({ where: { chatId: String(chat) }, create: { chatId: String(chat), language: lang }, update: {} }); return chat; };
const png = (k = 0) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(60 + k)]);
let admin: any, teacher: any, otherTeacher: any, s1: any, s2: any, s3: any, parent: any, g1: any, g2: any;

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", { env: { ...process.env }, stdio: "pipe" });
  db = (await import("./db")).db; Bot = await import("./telegram-bot"); Link = await import("./telegram-link"); Tx = await import("./bot-texts"); Tg = await import("./telegram"); Reset = await import("./password-reset");
  admin = await mk("ADMIN", "Admin Boss"); teacher = await mk("TEACHER", "Teacher Own"); otherTeacher = await mk("TEACHER", "Teacher Other");
  s1 = await mk("STUDENT", "Student Alpha"); s2 = await mk("STUDENT", "Student Beta"); s3 = await mk("STUDENT", "Student Gamma Secret"); parent = await mk("PARENT", "Parent Pat");
  g1 = await db.group.create({ data: { name: "Alpha Group", level: "A1", teacherId: teacher.id, startDate: new Date("2027-01-01T00:00:00Z"), capacity: 10, monthlyFee: 400000, room: "7" } });
  g2 = await db.group.create({ data: { name: "Other Group", level: "B1", teacherId: otherTeacher.id, startDate: new Date("2027-01-01T00:00:00Z"), capacity: 10, monthlyFee: 500000 } });
  await db.groupSchedule.create({ data: { groupId: g1.id, weekday: 1, startTime: "15:00", endTime: "16:30" } }); // Monday
  await db.groupSchedule.create({ data: { groupId: g2.id, weekday: 3, startTime: "10:00", endTime: "11:30" } });
  for (const [s, g] of [[s1, g1], [s2, g1], [s3, g2]] as const) await db.enrollment.create({ data: { studentId: s.id, groupId: g.id } });
  await db.parentStudent.create({ data: { parentId: parent.id, studentId: s1.id, relation: "MOTHER" } });
  await db.parentStudent.create({ data: { parentId: parent.id, studentId: s2.id, relation: "MOTHER" } });
});
afterAll(async () => { await db.$disconnect(); await testDb.drop(); fs.rmSync(storageDir, { recursive: true, force: true }); });

describe("connecting an account", () => {
  it("sharing your OWN Telegram contact connects the account whose phone it is (no link needed)", async () => {
    const u = await mk("STUDENT", "Phone Linker"); const chat = nextChat();
    await say(chat, "/start"); await press(chat, "lang:uz");
    expect(await last(chat)).toMatch(/telefon/i);
    await share(chat, u.phone);
    expect(await db.user.findUniqueOrThrow({ where: { id: u.id } })).toMatchObject({ telegramChatId: String(chat), telegramLang: "uz" });
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).phoneVerifiedAt).not.toBeNull();
    expect(await last(chat)).toContain("Phone Linker");
    expect(await db.auditLog.count({ where: { action: "telegram.link", entityId: u.id } })).toBe(1);
  });
  it("a forwarded contact, an unknown number, an inactive account and an account connected elsewhere never connect", async () => {
    const u = await mk("STUDENT", "Victim"); const chat = nextChat();
    await say(chat, "/start"); await press(chat, "lang:uz");
    await share(chat, u.phone, 12345); // somebody else's contact card (user_id differs)
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).telegramChatId).toBeNull();
    await share(chat, "+998901112299"); // a number with no account
    expect(await last(chat)).toMatch(/Telefon|telefon|hisob/);
    const off = await mk("STUDENT", "Inactive One", { status: "INACTIVE" }); await share(chat, off.phone);
    expect((await db.user.findUniqueOrThrow({ where: { id: off.id } })).telegramChatId).toBeNull();
    expect(await last(chat)).toMatch(/topilmadi|faol emas/);
    const taken = await mk("STUDENT", "Taken", { telegramChatId: "555000" }); await share(chat, taken.phone);
    expect((await db.user.findUniqueOrThrow({ where: { id: taken.id } })).telegramChatId).toBe("555000"); // not stolen
    expect(await last(chat)).toMatch(/boshqa Telegram/);
  });
  it("an admin-issued code connects once; a wrong, reused or expired code does not; only an admin issues codes", async () => {
    const u = await mk("TEACHER", "Code Teacher");
    expect(await Link.issueLinkCode(who(teacher), u.id, NOW)).toMatchObject({ ok: false, code: "forbidden" });
    const iss = await Link.issueLinkCode(who(admin), u.id, NOW); if (!iss.ok) throw new Error("issue");
    expect(iss.code).toMatch(/^[A-Z2-9]{8}$/);
    expect(await db.telegramToken.count({ where: { userId: u.id, purpose: "CODE", tokenHash: { contains: iss.code } } })).toBe(0); // stored hashed
    const bad = nextChat(); await say(bad, "ABCD2345"); expect(await last(bad)).toMatch(/yaroqsiz|muddati/);
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).telegramChatId).toBeNull();
    const chat = nextChat(); await say(chat, iss.code.toLowerCase().replace(/(....)/, "$1 "));
    expect(await db.user.findUniqueOrThrow({ where: { id: u.id } })).toMatchObject({ telegramChatId: String(chat) });
    const again = nextChat(); await say(again, iss.code); expect(await last(again)).toMatch(/yaroqsiz|muddati/); // single use
    expect(await db.auditLog.count({ where: { action: "telegram.code.issue", entityId: u.id, actorId: admin.id } })).toBe(1);
    const old = await Link.issueLinkCode(who(admin), u.id, new Date(NOW.getTime() - 25 * 3600_000)); if (!old.ok) throw new Error();
    const late = nextChat(); await say(late, old.code); expect(await last(late)).toMatch(/yaroqsiz|muddati/); // 24 hours are over
  });
  it("guessing codes is rate limited per chat", async () => {
    const chat = nextChat();
    for (let i = 0; i < 8; i++) await say(chat, "ZZZZ2222");
    await say(chat, "ZZZZ2222"); expect(await last(chat)).toMatch(/Juda koʻp urinish/);
  });
  it("an unconnected chat gets nothing but the connect prompt", async () => {
    const chat = nextChat(); await say(chat, "/start"); await press(chat, "lang:uz");
    await say(chat, Tx.BT.a_debtors.uz); expect(await last(chat)).toMatch(/telefon/i);
    expect((await texts(chat)).join("\n")).not.toContain("Student Alpha");
  });
  it("a deactivated account is cut off at the next request", async () => {
    const u = await mk("STUDENT", "Soon Gone"); const chat = await connect(u);
    await db.user.update({ where: { id: u.id }, data: { status: "INACTIVE" } });
    await say(chat, Tx.BT.m_pay.uz); expect(await last(chat)).not.toMatch(/Qarz|Toʻlov/);
  });
});

describe("role menus", () => {
  const labels = (role: string) => Tx.menuRows(role).flat().map((k) => Tx.BT[k].uz);
  it("each role sees its own buttons", () => {
    expect(labels("STUDENT")).toEqual(expect.arrayContaining(["📅 Jadvalim", "📝 Uy vazifalarim", "⭐ Baholarim", "✅ Davomatim", "💳 Toʻlovim", "🧾 Chek yuborish", "📢 Eʼlonlar"]));
    expect(labels("PARENT")).toEqual(expect.arrayContaining(["👨‍👩‍👧 Farzandlarim", "✅ Davomat", "📝 Uy vazifasi", "⭐ Baholar", "💳 Toʻlov va qarz", "🧾 Chek yuborish", "📢 Eʼlonlar"]));
    expect(labels("TEACHER")).toEqual(expect.arrayContaining(["📅 Bugungi darslarim", "👥 Guruhlarim", "📥 Tekshirilmagan vazifalar", "📱 Davomat uchun QR"]));
    expect(labels("ADMIN")).toEqual(expect.arrayContaining(["📊 Bugun", "💰 Qarzdorlar", "🧾 Tekshirilmagan cheklar", "🆕 Yangi oʻquvchilar"]));
    expect(labels("TEACHER")).not.toContain("💰 Qarzdorlar"); expect(labels("STUDENT")).not.toContain("📊 Bugun");
    expect(Bot.menuKeyboard("STUDENT", "ru").reply!.flat().map((b) => b.text)).toContain("📅 Моё расписание"); // Russian is available
  });
  it("a student sees only their own schedule and debt; other roles' buttons reveal nothing", async () => {
    const chat = await connect(s1);
    await say(chat, Tx.BT.m_schedule.uz); const sch = await last(chat);
    expect(sch).toContain("Alpha Group"); expect(sch).toContain("15:00–16:30"); expect(sch).not.toContain("Other Group");
    await say(chat, Tx.BT.m_pay.uz); expect(await last(chat)).toMatch(/Qarz: [\d ]+ soʻm|Qarz yoʻq/);
    await say(chat, Tx.BT.a_debtors.uz); // an admin button typed by a student
    expect(await last(chat)).toBe(Tx.bt("unknown", "uz")); await say(chat, Tx.BT.t_groups.uz); expect(await last(chat)).toBe(Tx.bt("unknown", "uz"));
  });
  it("a parent sees ONLY their linked children (never another student)", async () => {
    const chat = await connect(parent);
    await say(chat, Tx.BT.p_kids.uz); const kids = await last(chat);
    expect(kids).toContain("Student Alpha"); expect(kids).toContain("Student Beta"); expect(kids).not.toContain("Gamma");
    await say(chat, Tx.BT.p_pay.uz); const pay = await last(chat);
    expect(pay).toContain("Student Alpha"); expect(pay).toContain("Student Beta"); expect(pay).not.toContain("Gamma");
    await db.parentStudent.updateMany({ where: { parentId: parent.id, studentId: s2.id }, data: { status: "DISCONNECTED" } });
    await say(chat, Tx.BT.p_pay.uz); expect(await last(chat)).not.toContain("Student Beta"); // a disconnected child disappears at once
    await db.parentStudent.updateMany({ where: { parentId: parent.id, studentId: s2.id }, data: { status: "ACTIVE" } });
  });
  it("a teacher sees only their own groups; the admin sees the center", async () => {
    const tc = await connect(teacher);
    await say(tc, Tx.BT.t_groups.uz); const gr = await last(tc); expect(gr).toContain("Alpha Group"); expect(gr).not.toContain("Other Group");
    await say(tc, Tx.BT.t_today.uz); expect(await last(tc)).toContain("15:00–16:30"); // Monday
    await say(tc, Tx.BT.a_today.uz); expect(await last(tc)).toBe(Tx.bt("unknown", "uz"));
    const ac = await connect(admin);
    await say(ac, Tx.BT.a_today.uz); expect(await last(ac)).toMatch(/Bugun[\s\S]*Darslar: 1/);
    await db.user.update({ where: { id: s1.id }, data: { createdAt: new Date(NOW.getTime() - 86400_000) } });
    await say(ac, Tx.BT.a_new.uz); expect(await last(ac)).toContain("Student Alpha");
    await say(ac, Tx.BT.a_debtors.uz); expect(await last(ac)).toMatch(/Qarzdorlar|Muddati oʻtgan qarz yoʻq/);
  });
});

describe("payment receipts through the bot", () => {
  it("a student sends a photo, the amount and the month; the admins get it with Approve / Reject; approving records the payment once", async () => {
    const sc = await connect(s1), ac = await connect(admin);
    await say(sc, Tx.BT.m_receipt.uz); expect(await last(sc)).toMatch(/rasmini/);
    await sendPhoto(sc, png(1)); expect(await last(sc)).toMatch(/summasini/);
    await say(sc, "abc"); expect(await last(sc)).toMatch(/Summa notoʻgʻri/);
    await say(sc, "400 000"); expect(await last(sc)).toMatch(/Qaysi oy/);
    await press(sc, "rcm:2027-04");
    expect(await last(sc)).toMatch(/Chek yuborildi: 400 000/);
    const rec = await db.paymentReceipt.findFirstOrThrow({ where: { studentId: s1.id, source: "TELEGRAM" } });
    expect(rec).toMatchObject({ status: "PENDING", amount: 400000, forMonth: "2027-04", submittedById: s1.id });
    const card = (await db.outbox.findMany({ where: { chatId: String(ac), templateKey: "RECEIPT_SUBMITTED" } })).at(-1)!;
    expect(card.text).toContain("Student Alpha"); expect(card.text).toContain("400 000");
    expect(await db.telegramChat.findUniqueOrThrow({ where: { chatId: String(sc) } })).toMatchObject({ state: "" }); // the conversation is over
    // the admin presses Approve in Telegram; pressing again does nothing new
    await press(ac, `rc:ok:${rec.id}`); expect(await last(ac)).toMatch(/Tasdiqlandi\. Toʻlov yozildi/);
    await press(ac, `rc:ok:${rec.id}`); expect(await last(ac)).toMatch(/allaqachon/);
    expect(await db.payment.count({ where: { studentId: s1.id, amount: 400000 } })).toBe(1);
    expect(await db.paymentReceipt.findUniqueOrThrow({ where: { id: rec.id } })).toMatchObject({ status: "APPROVED", reviewedById: admin.id });
    const told = await db.outbox.findMany({ where: { chatId: String(sc), templateKey: "RECEIPT_REVIEWED" } });
    expect(told.length).toBe(1); expect(told[0]!.text).toMatch(/tasdiqlandi/i); // the student hears the result in Telegram
  });
  it("Reject asks for a reason, which goes to the student; a non-admin pressing the buttons changes nothing", async () => {
    const sc = await connect(s2), ac = await connect(admin), tc = await connect(teacher);
    await say(sc, Tx.BT.m_receipt.uz); await sendPhoto(sc, png(2)); await say(sc, "300000"); await press(sc, "rcm:2027-04");
    const rec = await db.paymentReceipt.findFirstOrThrow({ where: { studentId: s2.id, status: "PENDING" } });
    await press(sc, `rc:ok:${rec.id}`); await press(tc, `rc:no:${rec.id}`); await press(tc, `rc:ok:${rec.id}`); // a student / teacher presses admin buttons
    expect(await db.paymentReceipt.findUniqueOrThrow({ where: { id: rec.id } })).toMatchObject({ status: "PENDING" });
    await press(ac, `rc:no:${rec.id}`); expect(await last(ac)).toMatch(/sababini/);
    await say(ac, "x"); expect(await last(ac)).toMatch(/qisqa/); // still waiting for a proper reason
    await say(ac, "Chek oʻqilmayapti, qayta yuboring"); expect(await last(ac)).toMatch(/Rad etildi/);
    expect(await db.paymentReceipt.findUniqueOrThrow({ where: { id: rec.id } })).toMatchObject({ status: "REJECTED", rejectReason: "Chek oʻqilmayapti, qayta yuboring" });
    const told = (await db.outbox.findMany({ where: { chatId: String(sc), templateKey: "RECEIPT_REVIEWED" } })).at(-1)!;
    expect(told.text).toMatch(/rad etildi/i); expect(told.text).toContain("Chek oʻqilmayapti");
    expect(await db.payment.count({ where: { studentId: s2.id } })).toBe(0);
  });
  it("a parent with two children picks the child; only a linked child can be picked; a text file is refused", async () => {
    const pc = await connect(parent);
    await say(pc, Tx.BT.m_receipt.uz); expect(await last(pc)).toMatch(/Qaysi farzand/);
    await press(pc, `rcs:${s3.id}`); // not their child
    await sendPhoto(pc, png(3)); expect(await last(pc)).not.toMatch(/summasini/);
    await press(pc, `rcs:${s2.id}`); expect(await last(pc)).toMatch(/rasmini/);
    await sendPhoto(pc, Buffer.from("just some text, not a picture or a pdf at all")); expect(await last(pc)).toMatch(/Faqat rasm yoki PDF/);
    await sendPhoto(pc, png(4)); await say(pc, "250000"); await press(pc, "rcm:2027-04");
    expect(await db.paymentReceipt.findFirstOrThrow({ where: { submittedById: parent.id, studentId: s2.id } })).toMatchObject({ amount: 250000, source: "TELEGRAM", status: "PENDING" });
    expect(await db.paymentReceipt.count({ where: { studentId: s3.id } })).toBe(0);
  });
  it("the admin's queue button shows the waiting receipts with their buttons; a student cannot use it", async () => {
    const ac = await connect(admin);
    await say(ac, Tx.BT.a_receipts.uz);
    const t = await texts(ac); expect(t.some((x) => /Tekshirilmagan cheklar: \d+/.test(x))).toBe(true); expect(t.some((x) => x.includes("Yangi chek") && x.includes("250 000"))).toBe(true);
    const sc = await connect(s1); await say(sc, Tx.BT.a_receipts.uz); expect(await last(sc)).toMatch(/faqat administrator/);
  });
});

describe("settings, language and password", () => {
  it("notification switches are the website's switches; only this role's types can be changed; quiet hours are shown", async () => {
    const u = await mk("STUDENT", "Prefs Pupil"); const chat = await connect(u);
    await say(chat, Tx.BT.u_settings.uz); expect(await last(chat)).toMatch(/Jim vaqt: 21:00–08:00/);
    await press(chat, "pref:ANNOUNCEMENT");
    expect(await db.notificationPref.findUnique({ where: { userId_type: { userId: u.id, type: "ANNOUNCEMENT" } } })).toMatchObject({ telegram: false, inApp: true });
    await press(chat, "pref:ANNOUNCEMENT"); expect((await db.notificationPref.findUniqueOrThrow({ where: { userId_type: { userId: u.id, type: "ANNOUNCEMENT" } } })).telegram).toBe(true); // toggles back
    await press(chat, "pref:PAYROLL_PAID"); expect(await db.notificationPref.count({ where: { userId: u.id, type: "PAYROLL_PAID" } })).toBe(0); // not a student switch
  });
  it("the language can be changed from the menu and the menu follows", async () => {
    const u = await mk("STUDENT", "Lang Pupil"); const chat = await connect(u);
    await say(chat, Tx.BT.u_lang.uz); await press(chat, "lang:ru");
    expect(await db.user.findUniqueOrThrow({ where: { id: u.id } })).toMatchObject({ telegramLang: "ru" });
    await say(chat, Tx.BT.m_pay.ru); expect(await last(chat)).toMatch(/Долг|Долгов нет|Оплата/);
  });
  it("forgot password from the menu sends a code to the chat and the existing reset flow accepts it", async () => {
    const u = await mk("STUDENT", "Forgetful"); const chat = await connect(u);
    await say(chat, Tx.BT.u_forgot.uz);
    const code = /\b(\d{6})\b/.exec((await texts(chat)).find((t) => /kodi/i.test(t) && /\d{6}/.test(t)) ?? "")?.[1];
    expect(code).toBeTruthy();
    expect(await db.passwordResetCode.count({ where: { userId: u.id, usedAt: null } })).toBe(1);
    expect(await Reset.confirmReset(u.phone, code!, "BrandNew#2027", "ip-1", NOW)).toEqual({ ok: true });
    expect(await bcrypt.compare("BrandNew#2027", (await db.user.findUniqueOrThrow({ where: { id: u.id } })).passwordHash)).toBe(true);
    expect(await db.auditLog.count({ where: { action: "password.reset.requested", entityId: u.id } })).toBe(1);
  });
  it("forgot password for a chat that is not connected: the shared own contact starts it, a foreign contact does not", async () => {
    const u = await mk("STUDENT", "Locked Out"); const chat = nextChat();
    await say(chat, "/start"); await press(chat, "lang:uz"); await say(chat, "/forgot");
    await share(chat, u.phone, 999); // not their own contact
    expect(await db.passwordResetCode.count({ where: { userId: u.id } })).toBe(0);
    await say(chat, "/forgot"); await share(chat, u.phone);
    expect(await db.passwordResetCode.count({ where: { userId: u.id } })).toBe(1);
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).telegramChatId).toBeNull(); // asking for a code does not connect the chat
  });
});
