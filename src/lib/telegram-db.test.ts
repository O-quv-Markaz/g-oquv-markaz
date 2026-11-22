import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import bcrypt from "bcryptjs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), unstable_cache: (fn: unknown) => fn, revalidatePath: vi.fn() }));
// the adapter is real (simulator: no token) except sendMessage can be told to fail, to test retries
const control = { fail: false, blocked: false };
vi.mock("./telegram", async (orig) => { const a = await orig<typeof import("./telegram")>(); return { ...a, sendMessage: async (...x: Parameters<typeof a.sendMessage>) => (control.fail ? { status: "FAILED" as const, error: "telegram 500", blocked: control.blocked } : a.sendMessage(...x)) }; });
const file = path.join(os.tmpdir(), `tg-test-${process.pid}-${Date.now()}.db`);
process.env.DATABASE_URL = `file:${file}`; delete process.env.TELEGRAM_BOT_TOKEN;
type Db = typeof import("./db")["db"];
let db: Db, Bot: typeof import("./telegram-bot"), Link: typeof import("./telegram-link"), Out: typeof import("./outbox"), Reset: typeof import("./password-reset"), W: typeof import("./warnings"), Core: typeof import("./telegram-core"), Users: typeof import("./users-admin"), NS: typeof import("./notify-settings"), Notif: typeof import("./notifications");
let n = 0; const phoneOf = () => `+99890960${String(++n).padStart(4, "0")}`;
const NOW = new Date("2027-04-05T08:00:00Z"); // Monday 13:00 in Tashkent
let admin: any, teacher: any, other: any;
const mk = (role: string, name: string, extra: Record<string, unknown> = {}) => db.user.create({ data: { role, fullName: name, nameSearch: name.toLowerCase(), phone: phoneOf(), passwordHash: bcrypt.hashSync("OldPass1!", 4), ...extra } });
const actor = (u: { id: string; role: string }) => ({ id: u.id, role: u.role as "ADMIN" | "TEACHER" | "STUDENT" });
const upd = (chat: number, p: Record<string, unknown>) => ({ message: { from: { id: chat, language_code: "en" }, chat: { id: chat }, ...p } });
const start = (chat: number, tok?: string) => Bot.handleUpdate(upd(chat, { text: `/start${tok ? ` ${tok}` : ""}` }), NOW);
const lang = (chat: number, l: string) => Bot.handleUpdate({ callback_query: { id: "c", from: { id: chat }, data: `lang:${l}`, message: { chat: { id: chat } } } }, NOW);
const share = (chat: number, phone: string, userId: number | undefined = chat, from = chat) => Bot.handleUpdate(upd(from, { chat: { id: chat }, contact: { phone_number: phone, user_id: userId } }), NOW);
const tokenOf = (link: string) => link.split("start=")[1]!;
const bare = (p: string) => p.replace("+", "");
const lastText = async (chat: number) => (await db.outbox.findFirst({ where: { chatId: String(chat) }, orderBy: { createdAt: "desc" } }))?.text ?? "";

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", { env: { ...process.env }, stdio: "pipe" });
  db = (await import("./db")).db; Bot = await import("./telegram-bot"); Link = await import("./telegram-link"); Out = await import("./outbox"); Reset = await import("./password-reset"); W = await import("./warnings"); Core = await import("./telegram-core"); Users = await import("./users-admin"); NS = await import("./notify-settings"); Notif = await import("./notifications");
  admin = await mk("ADMIN", "Admin"); teacher = await mk("TEACHER", "Teacher"); other = await mk("TEACHER", "Other Teacher");
});
afterAll(async () => { await db.$disconnect(); for (const x of ["", "-journal"]) fs.rmSync(file + x, { force: true }); });

describe("phone verification through the bot", () => {
  it("the right contact verifies the phone and links the chat; the token works once", async () => {
    const s = await mk("STUDENT", "Verify Me"); const r = await Link.startVerify(actor(s), NOW); if (!r.ok) throw new Error("start");
    const tok = tokenOf(r.link); const chat = 910001;
    await start(chat, tok); expect(await db.telegramChat.findUnique({ where: { chatId: String(chat) } })).toMatchObject({ language: "" }); // language is asked first
    await lang(chat, "uz"); expect(await lastText(chat)).toMatch(/telefon/i);
    await share(chat, bare(s.phone));
    expect(await db.user.findUniqueOrThrow({ where: { id: s.id } })).toMatchObject({ telegramChatId: String(chat), telegramLang: "uz" });
    expect((await db.user.findUniqueOrThrow({ where: { id: s.id } })).phoneVerifiedAt).not.toBeNull();
    expect(await db.auditLog.count({ where: { action: "telegram.link", entityId: s.id } })).toBe(1);
    // single use: the same token cannot start another link
    await start(910002, tok); expect(await lastText(910002)).toMatch(/havola|ссылка|link/i); expect((await db.telegramChat.findUnique({ where: { chatId: "910002" } }))?.pendingTokenId ?? null).toBeNull();
  });
  it("a contact of another Telegram user (user_id differs) or another number is rejected and nothing is linked", async () => {
    const s = await mk("STUDENT", "Strict"); const r = await Link.startVerify(actor(s), NOW); if (!r.ok) throw new Error("start");
    const chat = 910010; await start(chat, tokenOf(r.link)); await lang(chat, "en");
    await share(chat, bare(s.phone), 555); // forwarded contact: user_id belongs to somebody else
    await share(chat, "998901112233"); // own contact but a different number
    expect(await db.user.findUniqueOrThrow({ where: { id: s.id } })).toMatchObject({ telegramChatId: null, phoneVerifiedAt: null });
    expect(await lastText(chat)).toMatch(/does not match/i);
    await share(chat, bare(s.phone)); expect((await db.user.findUniqueOrThrow({ where: { id: s.id } })).telegramChatId).toBe(String(chat)); // the right one still works
  });
  it("five wrong contacts lock the token", async () => {
    const s = await mk("STUDENT", "Locked"); const r = await Link.startVerify(actor(s), NOW); if (!r.ok) throw new Error("start");
    const chat = 910020; await start(chat, tokenOf(r.link)); await lang(chat, "en");
    for (let i = 0; i < 5; i++) await share(chat, "998901112233");
    await share(chat, bare(s.phone)); expect((await db.user.findUniqueOrThrow({ where: { id: s.id } })).telegramChatId).toBeNull();
  });
  it("an expired token is refused; issuing a new token invalidates the previous one", async () => {
    const s = await mk("STUDENT", "Expired"); const a = await Link.startVerify(actor(s), new Date(NOW.getTime() - 20 * 60_000)); if (!a.ok) throw new Error();
    await start(910030, tokenOf(a.link)); expect(await lastText(910030)).toMatch(/expired|muddati|устар/i);
    const b = await Link.startVerify(actor(s), NOW), c = await Link.startVerify(actor(s), NOW); if (!b.ok || !c.ok) throw new Error();
    await start(910031, tokenOf(b.link)); expect(await lastText(910031)).toMatch(/invalid|yaroqsiz|недействительна/i);
  });
  it("the tokens are stored hashed", async () => { const s = await mk("STUDENT", "Hashed"); const r = await Link.startVerify(actor(s), NOW); if (!r.ok) throw new Error(); const rows = await db.telegramToken.findMany({ where: { userId: s.id } }); expect(rows[0]!.tokenHash).not.toContain(tokenOf(r.link)); });
  it("/stop unsubscribes (unlinks) and /start without a token only welcomes", async () => {
    const s = await mk("TEACHER", "Staff Link"); const r = await Link.startVerify(actor(s), NOW); if (!r.ok) throw new Error();
    const chat = 910040; await start(chat, tokenOf(r.link)); await lang(chat, "ru"); await share(chat, bare(s.phone));
    expect((await db.user.findUniqueOrThrow({ where: { id: s.id } })).telegramChatId).toBe(String(chat));
    await Bot.handleUpdate(upd(chat, { text: "/stop" }), NOW);
    expect(await db.user.findUniqueOrThrow({ where: { id: s.id } })).toMatchObject({ telegramChatId: null, telegramLang: null });
    await start(910041); expect(await lastText(910041)).not.toBe("");
  });
  it("nothing happens for unknown updates", async () => { await expect(Bot.handleUpdate({}, NOW)).resolves.toBeUndefined(); });
});

describe("simulator behaviour", () => {
  it("messages go to the outbox as SIMULATED and no network call is made", async () => {
    const before = await db.outbox.count({ where: { status: "SIMULATED" } }); await start(910050);
    expect(await db.outbox.count({ where: { status: "SIMULATED" } })).toBeGreaterThan(before);
    const t = await import("./telegram"); expect(t.isSimulated()).toBe(true); expect(await t.sendMessage("1", "x")).toEqual({ status: "SIMULATED" });
  });
});

describe("guardian linking (siblings)", () => {
  it("the parent shares THEIR number and is linked to every student with that guardianPhone; only their children's events reach them", async () => {
    const gp = "+998905550001";
    const a = await mk("STUDENT", "Sib A", { guardianPhone: gp }), b = await mk("STUDENT", "Sib B", { guardianPhone: gp }), c = await mk("STUDENT", "Not Related", { guardianPhone: "+998905550002" });
    expect(await Link.startGuardian(actor(other), a.id, NOW)).toMatchObject({ ok: false, code: "forbidden" }); // a teacher with no link to the student
    expect(await Link.startGuardian(actor(c), a.id, NOW)).toMatchObject({ ok: false, code: "forbidden" }); // another student
    const noPhone = await mk("STUDENT", "No Phone"); expect(await Link.startGuardian(actor(admin), noPhone.id, NOW)).toMatchObject({ ok: false, code: "noGuardianPhone" });
    const r = await Link.startGuardian(actor(a), a.id, NOW); if (!r.ok) throw new Error("start"); // the student themself
    const chat = 910060; await start(chat, tokenOf(r.link)); await lang(chat, "en");
    await share(chat, "998901112233"); expect(await db.telegramGuardian.count({ where: { chatId: String(chat) } })).toBe(0); // not the parent's number
    await share(chat, bare(gp));
    expect(await db.telegramGuardian.findUnique({ where: { chatId: String(chat) } })).toMatchObject({ phone: gp });
    expect(await lastText(chat)).toContain("Sib A"); expect(await lastText(chat)).toContain("Sib B"); expect(await lastText(chat)).not.toContain("Not Related");
    expect((await Out.guardianChats(b.id)).length).toBe(1); expect((await Out.guardianChats(c.id)).length).toBe(0);
    expect(await Out.enqueueForGuardians(c.id, "ABSENCE_NOTICE", { student: "x", group: "g", date: "d" }, "t:c")).toBe(0);
    expect(await Out.enqueueForGuardians(b.id, "ABSENCE_NOTICE", { student: "Sib B", group: "g", date: "d" }, "t:b")).toBe(1);
    expect(await Out.enqueueForGuardians(b.id, "ABSENCE_NOTICE", { student: "Sib B", group: "g", date: "d" }, "t:b")).toBe(0); // same event: no duplicate
    expect((await Link.guardianStatus(actor(admin), a.id))?.linked).toBe(1);
  });
});

describe("forgot password", () => {
  async function linked(name: string) { const s = await mk("STUDENT", name); const r = await Link.startVerify(actor(s), NOW); if (!r.ok) throw new Error(); const chat = 920000 + n; await start(chat, tokenOf(r.link)); await lang(chat, "en"); await share(chat, bare(s.phone)); return { s, chat }; }
  const codeFor = async (chat: number) => /(\d{6})/.exec(await lastText(chat))![1]!;
  it("gives the same answer for unknown, unlinked and linked accounts; the code is hashed and expires", async () => {
    const { s, chat } = await linked("Reset One"); const unlinked = await mk("STUDENT", "No Telegram");
    const a = await Reset.requestReset("+998909999999", "1.1.1.1", NOW), b = await Reset.requestReset(unlinked.phone, "1.1.1.2", NOW), c = await Reset.requestReset(s.phone, "1.1.1.3", NOW);
    expect(a).toEqual(b); expect(b).toEqual(c);
    expect(await db.passwordResetCode.count({ where: { userId: unlinked.id } })).toBe(0);
    const row = await db.passwordResetCode.findFirstOrThrow({ where: { userId: s.id } }); const code = await codeFor(chat);
    expect(row.codeHash).not.toContain(code); expect(row.expiresAt.getTime() - NOW.getTime()).toBe(10 * 60_000);
    expect(await Reset.confirmReset(s.phone, code, "NewPass123", "2.2.2.2", new Date(NOW.getTime() + 11 * 60_000))).toMatchObject({ ok: false, code: "invalidCode" }); // expired
  });
  it("max 5 wrong attempts, then even the right code fails", async () => {
    const { s, chat } = await linked("Reset Two"); await Reset.requestReset(s.phone, "3.3.3.3", NOW); const code = await codeFor(chat); const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect(await Reset.confirmReset(s.phone, wrong, "NewPass123", "3.3.3.4", NOW)).toMatchObject({ ok: false });
    expect(await Reset.confirmReset(s.phone, code, "NewPass123", "3.3.3.5", NOW)).toMatchObject({ ok: false, code: "invalidCode" });
  });
  it("the right code sets the password once, rejects older sessions, is audited and cannot be reused", async () => {
    const { s, chat } = await linked("Reset Three"); await Reset.requestReset(s.phone, "4.4.4.4", NOW); const code = await codeFor(chat);
    expect(await Reset.confirmReset(s.phone, code, "weak", "4.4.4.5", NOW)).toMatchObject({ ok: false, code: "weakPassword" });
    expect(await Reset.confirmReset(s.phone, code, "NewPass123", "4.4.4.5", NOW)).toEqual({ ok: true });
    const u = await db.user.findUniqueOrThrow({ where: { id: s.id } });
    expect(await bcrypt.compare("NewPass123", u.passwordHash)).toBe(true); expect(u.passwordChangedAt?.getTime()).toBe(NOW.getTime());
    expect(Core.sessionPredatesPasswordChange(Math.floor(NOW.getTime() / 1000) - 30, u.passwordChangedAt)).toBe(true); // a session from before is rejected
    expect(await db.auditLog.count({ where: { action: "password.reset", entityId: s.id } })).toBe(1);
    expect(await Reset.confirmReset(s.phone, code, "OtherPass123", "4.4.4.6", NOW)).toMatchObject({ ok: false });
    expect(await lastText(chat)).toMatch(/changed/i);
  });
  it("a newer code replaces the older one; requests are rate limited per phone", async () => {
    const { s, chat } = await linked("Reset Four"); await Reset.requestReset(s.phone, "5.5.5.1", NOW); const first = await codeFor(chat);
    await Reset.requestReset(s.phone, "5.5.5.2", NOW); const second = await codeFor(chat);
    if (first !== second) expect(await Reset.confirmReset(s.phone, first, "NewPass123", "5.5.5.9", NOW)).toMatchObject({ ok: false });
    await Reset.requestReset(s.phone, "5.5.5.3", NOW); const sent = await db.outbox.count({ where: { chatId: String(chat), templateKey: "PASSWORD_RESET" } });
    await Reset.requestReset(s.phone, "5.5.5.4", NOW); // 4th within the window: silently dropped
    expect(await db.outbox.count({ where: { chatId: String(chat), templateKey: "PASSWORD_RESET" } })).toBe(sent);
  });
  it("staff can reset too", async () => { const t = await mk("TEACHER", "Staff Reset"); const r = await Link.startVerify(actor(t), NOW); if (!r.ok) throw new Error(); await start(920900, tokenOf(r.link)); await lang(920900, "en"); await share(920900, bare(t.phone)); await Reset.requestReset(t.phone, "6.6.6.6", NOW); expect(await Reset.confirmReset(t.phone, await codeFor(920900), "StaffPass123", "6.6.6.7", NOW)).toEqual({ ok: true }); });
});

describe("outbox: quiet hours, retries, rate limit", () => {
  it("queued in quiet hours -> held until morning; outside -> immediately", async () => {
    const night = new Date("2027-04-05T17:00:00Z"); // 22:00 local
    const a = await Out.enqueue({ chatId: "930001", templateKey: "X", text: "hello", now: night }), b = await Out.enqueue({ chatId: "930001", templateKey: "X", text: "hello", now: NOW }), c = await Out.enqueue({ chatId: "930001", templateKey: "X", text: "code", now: night, immediate: true });
    const rows = await db.outbox.findMany({ where: { id: { in: [a!.id, b!.id, c!.id] } } }); const by = new Map(rows.map((r) => [r.id, r]));
    expect(by.get(a!.id)!.scheduledAt.toISOString()).toBe("2027-04-06T03:00:00.000Z"); expect(by.get(b!.id)!.scheduledAt.getTime()).toBe(NOW.getTime()); expect(by.get(c!.id)!.scheduledAt.getTime()).toBe(night.getTime());
    expect((await Out.processOutbox(night)).sent).toBeGreaterThanOrEqual(1); expect((await db.outbox.findUniqueOrThrow({ where: { id: a!.id } })).status).toBe("PENDING"); // still held
    await Out.processOutbox(new Date("2027-04-06T03:00:00Z")); expect((await db.outbox.findUniqueOrThrow({ where: { id: a!.id } })).status).toBe("SIMULATED");
  });
  it("a failing send is retried with back-off, fails after 5 attempts and can be resent by an admin only", async () => {
    const row = await Out.enqueue({ chatId: "930002", templateKey: "X", text: "retry me", now: NOW, dedupeKey: "retry-1" }); control.fail = true;
    let t = NOW; for (let i = 0; i < 5; i++) { await Out.processOutbox(t); t = new Date(t.getTime() + 30 * 60_000); }
    const failed = await db.outbox.findUniqueOrThrow({ where: { id: row!.id } }); expect(failed).toMatchObject({ status: "FAILED", attempts: 5 }); expect(failed.lastError).toContain("telegram");
    control.fail = false;
    expect(await Out.resendFailed(actor(teacher), row!.id)).toEqual({ ok: false }); expect(await Out.listOutbox(actor(teacher), {})).toBeNull();
    expect(await Out.resendFailed(actor(admin), row!.id)).toEqual({ ok: true, count: 1 }); await Out.processOutbox(t);
    expect((await db.outbox.findUniqueOrThrow({ where: { id: row!.id } })).status).toBe("SIMULATED");
  });
  it("a blocked bot (403) unlinks the chat and does not retry", async () => {
    const s = await mk("STUDENT", "Blocked", { telegramChatId: "930003", telegramLang: "en" }); control.fail = true; control.blocked = true;
    const row = await Out.enqueue({ userId: s.id, chatId: "930003", templateKey: "X", text: "x", now: NOW }); await Out.processOutbox(NOW);
    expect((await db.outbox.findUniqueOrThrow({ where: { id: row!.id } })).status).toBe("FAILED"); expect((await db.user.findUniqueOrThrow({ where: { id: s.id } })).telegramChatId).toBeNull();
    control.fail = false; control.blocked = false;
  });
  it("a batch is capped (rate limit) and the dedupe key makes enqueue idempotent", async () => {
    for (let i = 0; i < 30; i++) await Out.enqueue({ chatId: "930004", templateKey: "BULK", text: `m${i}`, now: NOW });
    expect(await Out.enqueue({ chatId: "930004", templateKey: "BULK", text: "dup", now: NOW, dedupeKey: "same" })).not.toBeNull(); expect(await Out.enqueue({ chatId: "930004", templateKey: "BULK", text: "dup", now: NOW, dedupeKey: "same" })).toBeNull();
    const before = await db.outbox.count({ where: { chatId: "930004", status: "PENDING" } }); await Out.processOutbox(NOW, 10);
    expect(before - (await db.outbox.count({ where: { chatId: "930004", status: "PENDING" } }))).toBeLessThanOrEqual(10);
  });
  it("notify() also queues a Telegram copy only when linked and allowed; 'My notifications' can switch either channel off", async () => {
    const s = await mk("STUDENT", "Notif", { telegramChatId: "930005", telegramLang: "ru" });
    await Notif.notify(s.id, "ANNOUNCEMENT", { id: "a1", title: "Hello" });
    expect(await db.outbox.count({ where: { userId: s.id, templateKey: "ANNOUNCEMENT" } })).toBe(1); expect((await db.outbox.findFirstOrThrow({ where: { userId: s.id } })).text).toContain("Объявление");
    await db.notificationPref.create({ data: { userId: s.id, type: "ANNOUNCEMENT", inApp: false, telegram: false } });
    await Notif.notify(s.id, "ANNOUNCEMENT", { id: "a2", title: "Again" });
    expect(await db.outbox.count({ where: { userId: s.id, templateKey: "ANNOUNCEMENT" } })).toBe(1); expect(await db.notification.count({ where: { userId: s.id } })).toBe(1);
    const plain = await mk("STUDENT", "No Link"); await Notif.notify(plain.id, "ANNOUNCEMENT", { id: "a", title: "t" }); expect(await db.outbox.count({ where: { userId: plain.id } })).toBe(0);
    await Notif.notifyMany([s.id], "ANNOUNCEMENT", { id: "a3", title: "x" }, { telegram: false }); expect(await db.outbox.count({ where: { userId: s.id, templateKey: "ANNOUNCEMENT" } })).toBe(1);
  });
});

describe("warnings", () => {
  let g: any, sch: any[], G1 = "+998905551001", guardianChat = 940001;
  const att = (studentId: string, date: string, status: string, scheduleId = sch[0].id) => db.attendance.create({ data: { studentId, groupId: g.id, scheduleId, lessonDate: date, startTime: "10:00", endTime: "11:00", status, source: "SYSTEM" } });
  const guardianMsgs = (tpl: string) => db.outbox.count({ where: { chatId: String(guardianChat), templateKey: tpl } });
  beforeAll(async () => {
    g = await db.group.create({ data: { name: "W Group", teacherId: teacher.id, startDate: new Date("2027-01-01T00:00:00Z"), schedule: { create: [{ weekday: 4, startTime: "10:00", endTime: "11:00" }, { weekday: 5, startTime: "10:00", endTime: "11:00" }, { weekday: 6, startTime: "10:00", endTime: "11:00" }] } }, include: { schedule: true } });
    sch = [...g.schedule].sort((a: any, b: any) => a.weekday - b.weekday); // Thu, Fri, Sat
    await db.telegramGuardian.create({ data: { chatId: String(guardianChat), phone: G1, language: "en" } });
  });
  it("absence: guardian notice for a finalized ABSENT lesson; never EXCUSED, holiday or cancelled; idempotent", async () => {
    const mkS = (name: string) => mk("STUDENT", name, { guardianPhone: G1 });
    const a = await mkS("Abs A"), ex = await mkS("Abs Excused"), hol = await mkS("Abs Holiday"), can = await mkS("Abs Cancelled");
    for (const s of [a, ex, hol, can]) await db.enrollment.create({ data: { studentId: s.id, groupId: g.id } });
    await att(a.id, "2027-04-03", "ABSENT", sch[2].id); await att(ex.id, "2027-04-03", "EXCUSED", sch[2].id);
    await db.holiday.create({ data: { name: "H", startDate: "2027-04-01", endDate: "2027-04-01", createdById: admin.id } }); await att(hol.id, "2027-04-01", "ABSENT", sch[0].id);
    await db.lessonException.create({ data: { groupId: g.id, scheduleId: sch[1].id, lessonDate: "2027-04-02", type: "CANCELLED", reason: "sick", createdById: admin.id } }); await att(can.id, "2027-04-02", "ABSENT", sch[1].id);
    const r1 = await W.runWarnings(NOW); expect(r1.absence).toBe(1); expect(await guardianMsgs("ABSENCE_NOTICE")).toBe(1);
    expect((await db.outbox.findFirstOrThrow({ where: { chatId: String(guardianChat), templateKey: "ABSENCE_NOTICE" } })).text).toContain("Abs A");
    await W.runWarnings(NOW); expect(await guardianMsgs("ABSENCE_NOTICE")).toBe(1); // rerun: nothing new
    await Notif.notify; // (keeps the import used)
    // optional notice to the student
    await NS.saveNotifySettings(actor(admin), { ...NS.NOTIFY_DEFAULTS, absenceToStudent: true }); await db.outbox.deleteMany({ where: { dedupeKey: { startsWith: "absence:" } } });
    await W.runWarnings(NOW); expect(await db.notification.count({ where: { userId: a.id, type: "ABSENCE_NOTICE" } })).toBe(1); await W.runWarnings(NOW); expect(await db.notification.count({ where: { userId: a.id, type: "ABSENCE_NOTICE" } })).toBe(1);
    await NS.saveNotifySettings(actor(admin), { ...NS.NOTIFY_DEFAULTS, absenceEnabled: false }); await db.outbox.deleteMany({ where: { dedupeKey: { startsWith: "absence:" } } });
    expect((await W.runWarnings(NOW)).absence).toBe(0); await NS.saveNotifySettings(actor(admin), NS.NOTIFY_DEFAULTS);
  });
  it("low attendance: rate over the window (unified function) or an absence streak; teacher + admin once a week", async () => {
    const low = await mk("STUDENT", "Low Rate", { guardianPhone: G1 }); await db.enrollment.create({ data: { studentId: low.id, groupId: g.id } });
    for (let d = 10; d <= 19; d++) await att(low.id, `2027-03-${d}`, [10, 13, 16, 19].includes(d) ? "PRESENT" : "ABSENT"); // 4 present, 6 absent = 40 %, newest lesson present (no streak)
    await att(low.id, "2027-03-20", "EXCUSED"); // excused: not counted
    const streak = await mk("STUDENT", "Streak"); await db.enrollment.create({ data: { studentId: streak.id, groupId: g.id } });
    for (let d = 1; d <= 20; d++) await att(streak.id, `2027-03-${String(d).padStart(2, "0")}`, "PRESENT"); for (const d of ["03-21", "03-22", "03-23"]) await att(streak.id, `2027-${d}`, "ABSENT"); // 87 % but 3 in a row
    const fine = await mk("STUDENT", "Fine"); await db.enrollment.create({ data: { studentId: fine.id, groupId: g.id } }); for (let d = 1; d <= 9; d++) await att(fine.id, `2027-03-0${d}`, "PRESENT"); await att(fine.id, "2027-03-25", "ABSENT");
    await W.runWarnings(NOW);
    const cnt = (uid: string, studentName: string) => db.notification.findMany({ where: { userId: uid, type: "LOW_ATTENDANCE" } }).then((r) => r.filter((x) => JSON.parse(x.payload).student === studentName).length);
    expect(await cnt(teacher.id, "Low Rate")).toBe(1); expect(await cnt(admin.id, "Low Rate")).toBe(1); expect(await cnt(teacher.id, "Streak")).toBe(1); expect(await cnt(teacher.id, "Fine")).toBe(0); expect(await cnt(other.id, "Low Rate")).toBe(0);
    expect(JSON.parse((await db.notification.findFirstOrThrow({ where: { userId: teacher.id, type: "LOW_ATTENDANCE", payload: { contains: "Low Rate" } } })).payload)).toMatchObject({ reason: "rate", rate: 40 });
    await W.runWarnings(new Date(NOW.getTime() + 2 * 86_400_000)); expect(await cnt(teacher.id, "Low Rate")).toBe(1); // same week: no repeat
    await W.runWarnings(new Date(NOW.getTime() + 7 * 86_400_000)); expect(await cnt(teacher.id, "Low Rate")).toBe(2); // next week: reminded again
    expect(await guardianMsgs("LOW_ATTENDANCE")).toBe(0); // guardian copy is OFF by default
  });
  it("payment reminders: due soon, overdue steps, once each, optional guardian", async () => {
    const p = await mk("STUDENT", "Payer", { guardianPhone: G1 }); const e = await db.enrollment.create({ data: { studentId: p.id, groupId: g.id } });
    const inv = (start: string, due: string, amount = 400000, paid = 0) => db.invoice.create({ data: { enrollmentId: e.id, studentId: p.id, groupId: g.id, periodStart: start, periodEnd: start, dueDate: due, amount, originalAmount: amount, paidAmount: paid, status: paid ? "PARTIAL" : "UNPAID" } });
    const soon = await inv("2027-04-08", "2027-04-08"), late = await inv("2027-03-31", "2027-03-31"), paid = await inv("2027-04-01", "2027-04-01", 100, 100);
    await db.invoice.update({ where: { id: paid.id }, data: { status: "PAID" } });
    const r = await W.runWarnings(NOW); expect(r.due).toBe(1); expect(r.overdue).toBe(1); // due 04-08 is exactly 3 days away; 03-31 + 3 grace = 04-03 -> late
    const n = (t: string) => db.notification.count({ where: { userId: p.id, type: t } }); expect(await n("PAYMENT_DUE_SOON")).toBe(1); expect(await n("PAYMENT_OVERDUE")).toBe(1);
    await W.runWarnings(NOW); expect(await n("PAYMENT_DUE_SOON")).toBe(1); expect(await n("PAYMENT_OVERDUE")).toBe(1); // idempotent
    await W.runWarnings(new Date(NOW.getTime() + 3 * 86_400_000)); expect(await n("PAYMENT_OVERDUE")).toBe(1 + 1 + 0 >= 2 ? 2 : 1); // step 2 for the old invoice + step 1 for the 04-08 one (grace ends 04-11: not yet)
    void soon; void late;
    expect(await guardianMsgs("PAYMENT_OVERDUE")).toBe(0);
    await NS.saveNotifySettings(actor(admin), { ...NS.NOTIFY_DEFAULTS, payToGuardian: true }); await db.outbox.deleteMany({ where: { dedupeKey: { startsWith: "over:" } } }); await db.notification.deleteMany({ where: { userId: p.id } });
    await W.runWarnings(NOW); expect(await guardianMsgs("PAYMENT_OVERDUE")).toBe(1); await NS.saveNotifySettings(actor(admin), NS.NOTIFY_DEFAULTS);
  });
});

describe("permissions", () => {
  it("only an admin reads the log, changes the settings, manages users, uses the simulator", async () => {
    const { can } = await import("./permissions");
    for (const a of ["settings:notifications", "settings:payments", "messages:read", "users:manage", "telegram:simulate"] as const) { expect(can(actor(admin), a), a).toBe(true); expect(can(actor(teacher), a), a).toBe(false); expect(can(actor({ id: "s", role: "STUDENT" }), a), a).toBe(false); }
    expect(await NS.saveNotifySettings(actor(teacher), NS.NOTIFY_DEFAULTS)).toEqual({ ok: false, code: "forbidden" });
    expect(await NS.saveNotifySettings(actor(admin), { ...NS.NOTIFY_DEFAULTS, lowRate: 500 })).toEqual({ ok: false, code: "invalid" });
    expect(await Users.listStaff(actor(teacher))).toBeNull();
  });
  it("users and roles: create with a temporary password, deactivate, reset; no self-harm, never the last admin", async () => {
    expect(await Users.createStaff(actor(teacher), { fullName: "X Y", phone: "+998909990000", role: "TEACHER" })).toMatchObject({ ok: false, code: "forbidden" });
    const c = await Users.createStaff(actor(admin), { fullName: "New Teacher", phone: "+998 90 999 11 22", email: "", role: "TEACHER" }); if (!c.ok) throw new Error("create");
    const row = await db.user.findUniqueOrThrow({ where: { id: c.id } }); expect(row).toMatchObject({ role: "TEACHER", mustChangePassword: true }); expect(await bcrypt.compare(c.tempPassword, row.passwordHash)).toBe(true);
    expect(await Users.createStaff(actor(admin), { fullName: "Dup", phone: "+998909991122", role: "ADMIN" })).toMatchObject({ ok: false, code: "phoneTaken" });
    expect(await Users.createStaff(actor(admin), { fullName: "Bad", phone: "123", role: "ADMIN" })).toMatchObject({ ok: false, code: "invalid" });
    const r = await Users.resetStaffPassword(actor(admin), c.id); if (!r.ok) throw new Error("reset"); expect((await db.user.findUniqueOrThrow({ where: { id: c.id } })).passwordChangedAt).not.toBeNull(); expect(r.tempPassword).not.toBe(c.tempPassword);
    expect(await Users.resetStaffPassword(actor(admin), admin.id)).toMatchObject({ ok: false, code: "self" });
    expect(await Users.setStaffActive(actor(admin), c.id, false)).toEqual({ ok: true }); expect((await db.user.findUniqueOrThrow({ where: { id: c.id } })).status).toBe("INACTIVE");
    expect(await Users.setStaffActive(actor(admin), admin.id, false)).toMatchObject({ ok: false, code: "self" });
    const second = await mk("ADMIN", "Second Admin"); await db.user.updateMany({ where: { role: "ADMIN", id: { notIn: [admin.id, second.id] } }, data: { status: "INACTIVE" } });
    expect(await Users.setStaffActive(actor(second), admin.id, false)).toEqual({ ok: true }); expect(await Users.setStaffActive(actor(admin), second.id, false)).toMatchObject({ ok: false, code: "lastAdmin" });
    expect(await db.auditLog.count({ where: { action: { in: ["user.create", "user.password.reset", "user.deactivate"] } } })).toBeGreaterThanOrEqual(3);
  });
  it("the matrix mirrors can()", () => { expect(Users.levelFor("ADMIN", ["expense:manage"])).toBe("full"); expect(Users.levelFor("TEACHER", ["expense:manage", "payroll:manage"])).toBe("none"); expect(Users.levelFor("STUDENT", ["report:view"])).toBe("none"); });
});
