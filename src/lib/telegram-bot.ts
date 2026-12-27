import "server-only";
import { audit } from "./audit";
import { BT, bt, menuKeyOf, menuRows, money, pairs, type MenuKey } from "./bot-texts";
import { menuView, studentsOf, type Actor } from "./bot-menu";
import { db } from "./db";
import { sniffAttachment } from "./expense-db";
import { prefTypesFor } from "./notifications-core";
import { getNotifySettings } from "./notify-settings";
import { getNow } from "./now";
import { sendResetCode } from "./password-reset";
import { can } from "./permissions";
import { normalizeUzPhone } from "./phone";
import { rateLimit } from "./rate-limit";
import { approveReceipt, rejectReceipt, submitReceipt } from "./receipt-db";
import { monthOptions } from "./receipt-core";
import { localDateKey } from "./schedule";
import { storage } from "./storage";
import { reply, unlinkChat } from "./outbox";
import { answerCallback, clearButtons, downloadFile, type Keyboard, type TgUpdate } from "./telegram";
import { sendReceiptCard } from "./telegram-receipts";
import { looksLikeLinkCode, normalizeLinkCode } from "./telegram-link";
import { BOT_LANGS, MAX_ATTEMPTS, botText, contactMatches, hashToken, isBotLang, secretState, type BotLang } from "./telegram-core";
import { randomUUID } from "node:crypto";

const LANG_KB: Keyboard = { inline: [[{ text: "O‘zbekcha", data: "lang:uz" }, { text: "Русский", data: "lang:ru" }, { text: "English", data: "lang:en" }]] };
const guess = (code?: string): BotLang => (code?.startsWith("ru") ? "ru" : code?.startsWith("uz") ? "uz" : "en");
const appUrl = () => (process.env.APP_URL ?? "").replace(/\/$/, "");

/** The role menu as a keyboard that stays on screen. */
export const menuKeyboard = (role: string, lang: BotLang): Keyboard => ({ reply: menuRows(role).map((r) => r.map((k) => ({ text: BT[k][lang] }))), persistent: true });
const cancelKeyboard = (lang: BotLang): Keyboard => ({ reply: [[{ text: bt("cancelBtn", lang) }]], persistent: true });

async function langOf(chatId: string, fallback?: string): Promise<BotLang> {
  const c = await db.telegramChat.findUnique({ where: { chatId }, select: { language: true } });
  return isBotLang(c?.language) ? c!.language as BotLang : guess(fallback);
}
/** Who this chat belongs to, read from the database on every request. Null = not connected (or the account is no longer active). */
async function actorOf(chatId: string): Promise<Actor | null> {
  const u = await db.user.findFirst({ where: { telegramChatId: chatId, status: "ACTIVE" }, select: { id: true, role: true, fullName: true, telegramLang: true, preferredLocale: true } });
  if (!u) return null;
  const lang = isBotLang(u.telegramLang) ? u.telegramLang as BotLang : await langOf(chatId, u.preferredLocale);
  return { id: u.id, role: u.role, fullName: u.fullName, lang };
}
async function askShare(chatId: string, lang: BotLang, text = botText("shareAsk", lang)) {
  await reply(chatId, text, { keyboard: { reply: [[{ text: botText("shareButton", lang), requestContact: true }]] } });
}

// ---------------------------------------------------------------- conversation state (small, per chat)
interface StateData { studentId?: string; tmp?: string; amount?: number; id?: string; mid?: number }
async function getState(chatId: string): Promise<{ state: string; data: StateData }> {
  const c = await db.telegramChat.findUnique({ where: { chatId }, select: { state: true, stateData: true } });
  let data: StateData = {}; try { data = JSON.parse(c?.stateData ?? "{}") as StateData; } catch { /* reset */ }
  return { state: c?.state ?? "", data };
}
async function setState(chatId: string, state: string, data: StateData = {}) {
  await db.telegramChat.upsert({ where: { chatId }, create: { chatId, language: "", state, stateData: JSON.stringify(data) }, update: { state, stateData: JSON.stringify(data) } });
}
async function clearState(chatId: string) {
  const { data } = await getState(chatId);
  if (data.tmp) await storage.delete(data.tmp).catch(() => undefined);
  await setState(chatId, "", {});
}

/** One entry point for webhook, polling and the simulator. Never throws on bad input; unknown updates are ignored. */
export async function handleUpdate(update: TgUpdate, now: Date = getNow()): Promise<void> {
  const cb = update.callback_query;
  if (cb) return onCallback(cb, now);
  const msg = update.message; if (!msg) return;
  const chatId = String(msg.chat.id), from = msg.from?.id;
  if (msg.contact) return onContact(chatId, from, msg.contact, now, msg.from?.language_code);
  if (msg.photo?.length || msg.document) return onFile(chatId, msg, now);
  const text = (msg.text ?? "").trim();
  if (/^\/start(\s|$)/.test(text)) return onStart(chatId, text.split(/\s+/)[1], now, msg.from?.language_code);
  if (/^\/stop(\s|$)/.test(text)) { const lang = await langOf(chatId, msg.from?.language_code); await unlinkChat(chatId); await reply(chatId, botText("stopped", lang), { keyboard: { remove: true } }); return; }
  if (/^\/language(\s|$)/.test(text)) { await reply(chatId, botText("chooseLang", "en"), { keyboard: LANG_KB }); return; }
  const actor = await actorOf(chatId);
  if (!actor) return onUnlinkedText(chatId, text, now, msg.from?.language_code);
  if (/^\/(menu|help)(\s|$)/.test(text)) { await clearState(chatId); await reply(chatId, bt("menuHint", actor.lang), { keyboard: menuKeyboard(actor.role, actor.lang) }); return; }
  if (/^\/forgot(\s|$)/.test(text)) return onMenu(actor, chatId, "u_forgot", now);
  if (text === bt("cancelBtn", actor.lang) || /^\/cancel(\s|$)/.test(text)) { await clearState(chatId); await reply(chatId, bt("cancelled", actor.lang), { keyboard: menuKeyboard(actor.role, actor.lang) }); return; }
  const key = menuKeyOf(text);
  if (key) return onMenu(actor, chatId, key, now);
  const st = await getState(chatId);
  if (st.state === "receipt.amount") return onAmount(actor, chatId, text, st.data);
  if (st.state === "reject.reason") return onRejectReason(actor, chatId, text, st.data, now);
  await reply(chatId, bt("unknown", actor.lang), { keyboard: menuKeyboard(actor.role, actor.lang) });
}

// ---------------------------------------------------------------- not connected
async function onUnlinkedText(chatId: string, text: string, now: Date, langCode?: string) {
  const lang = await langOf(chatId, langCode);
  if (looksLikeLinkCode(text)) return onCode(chatId, text, now, langCode);
  if (/^\/forgot(\s|$)/.test(text)) { await setState(chatId, "forgot.contact"); await askShare(chatId, lang, bt("forgotAsk", lang)); return; }
  const known = await db.telegramChat.findUnique({ where: { chatId }, select: { language: true } });
  if (!known || !isBotLang(known.language)) { await reply(chatId, botText("chooseLang", "en"), { keyboard: LANG_KB }); return; }
  await askShare(chatId, lang, bt("askLink", lang));
}

async function setLanguage(chatId: string, lang: BotLang) {
  await db.telegramChat.upsert({ where: { chatId }, create: { chatId, language: lang }, update: { language: lang } });
  await db.user.updateMany({ where: { telegramChatId: chatId }, data: { telegramLang: lang } });
  await db.telegramGuardian.updateMany({ where: { chatId }, data: { language: lang } });
  const chat = await db.telegramChat.findUnique({ where: { chatId } });
  const actor = await actorOf(chatId);
  if (actor) { await reply(chatId, botText("langSet", lang), { keyboard: menuKeyboard(actor.role, lang) }); return; }
  await reply(chatId, botText("langSet", lang));
  if (chat?.pendingTokenId) await askShare(chatId, lang); // the link flow continues after the language is chosen
  else await askShare(chatId, lang, bt("askLink", lang));
}

async function onStart(chatId: string, param: string | undefined, now: Date, langCode?: string) {
  if (param && looksLikeLinkCode(param)) { await db.telegramChat.upsert({ where: { chatId }, create: { chatId, language: "" }, update: {} }); return onCode(chatId, param, now, langCode); }
  const known = await db.telegramChat.findUnique({ where: { chatId } });
  let tokenId: string | null = null;
  if (param) {
    const t = await db.telegramToken.findUnique({ where: { tokenHash: hashToken(param) } });
    if (t && secretState(t, now) === "ok") tokenId = t.id;
    else { await reply(chatId, botText("badToken", known && isBotLang(known.language) ? known.language as BotLang : guess(langCode))); return; }
  }
  const chosen = known && isBotLang(known.language);
  await db.telegramChat.upsert({ where: { chatId }, create: { chatId, language: "", pendingTokenId: tokenId }, update: { pendingTokenId: tokenId, state: "", stateData: "{}" } });
  // The language is chosen on /start (once per chat; /language changes it later).
  if (!chosen) { await reply(chatId, botText("chooseLang", "en"), { keyboard: LANG_KB }); return; }
  const lang = known!.language as BotLang;
  if (tokenId) { await askShare(chatId, lang); return; }
  const actor = await actorOf(chatId);
  if (actor) await reply(chatId, bt("linkedHi", lang, { name: actor.fullName }), { keyboard: menuKeyboard(actor.role, lang) });
  else await askShare(chatId, lang, bt("askLink", lang));
}

// ---------------------------------------------------------------- connecting: contact (own phone) or a code from the admin
type LinkTarget = { id: string; role: string; fullName: string };
async function finishLink(chatId: string, target: LinkTarget, lang: BotLang, now: Date, how: "phone" | "code") {
  await db.$transaction(async (tx) => {
    await tx.user.updateMany({ where: { telegramChatId: chatId, id: { not: target.id } }, data: { telegramChatId: null, telegramLang: null, telegramLinkedAt: null } });
    await tx.user.update({ where: { id: target.id }, data: { ...(how === "phone" ? { phoneVerifiedAt: now } : {}), telegramChatId: chatId, telegramLang: lang, telegramLinkedAt: now } });
    await audit({ actorId: target.id, action: "telegram.link", entityType: "User", entityId: target.id, metadata: { phoneVerified: how === "phone", via: how } }, tx);
  });
  await db.telegramChat.update({ where: { chatId }, data: { pendingTokenId: null, state: "", stateData: "{}" } }).catch(() => undefined);
  await reply(chatId, bt("linkedHi", lang, { name: target.fullName }), { keyboard: menuKeyboard(target.role, lang), userId: target.id });
}

async function onCode(chatId: string, raw: string, now: Date, langCode?: string) {
  const lang = await langOf(chatId, langCode);
  if (!rateLimit(`tgcode:${chatId}`, 8, 10 * 60_000).ok) { await reply(chatId, bt("codeTooMany", lang)); return; }
  const tok = await db.telegramToken.findUnique({ where: { tokenHash: hashToken(normalizeLinkCode(raw)) } });
  const user = tok && tok.purpose === "CODE" && secretState(tok, now) === "ok" ? await db.user.findFirst({ where: { id: tok.userId, status: "ACTIVE" }, select: { id: true, role: true, fullName: true } }) : null;
  if (!tok || !user) { await reply(chatId, bt("codeBad", lang)); return; }
  const claim = await db.telegramToken.updateMany({ where: { id: tok.id, usedAt: null }, data: { usedAt: now } }); // single use, even with two chats typing it at once
  if (claim.count === 0) { await reply(chatId, bt("codeBad", lang)); return; }
  await db.telegramChat.upsert({ where: { chatId }, create: { chatId, language: isBotLang(lang) ? lang : "" }, update: {} });
  await finishLink(chatId, user, lang, now, "code");
}

async function onContact(chatId: string, fromId: number | undefined, contact: { phone_number: string; user_id?: number }, now: Date, langCode?: string) {
  const chat = await db.telegramChat.findUnique({ where: { chatId } });
  const lang = await langOf(chatId, langCode);
  if (chat?.state === "forgot.contact") return onForgotContact(chatId, fromId, contact, lang, now);
  if (!chat?.pendingTokenId) return linkByPhone(chatId, fromId, contact, lang, now);
  const token = await db.telegramToken.findUnique({ where: { id: chat.pendingTokenId } });
  if (!token || secretState(token, now) !== "ok") { await reply(chatId, botText("badToken", lang), { keyboard: { remove: true } }); return; }
  const target = await db.user.findUnique({ where: { id: token.userId }, select: { id: true, role: true, phone: true, guardianPhone: true, status: true, fullName: true } });
  const expected = token.purpose === "GUARDIAN" ? target?.guardianPhone : target?.phone;
  if (!target || target.status !== "ACTIVE" || !contactMatches({ contactUserId: contact.user_id, fromId, contactPhone: contact.phone_number, expectedPhone: expected })) {
    await db.telegramToken.update({ where: { id: token.id }, data: { attempts: { increment: 1 } } }); // 5 wrong tries lock the token
    await reply(chatId, botText(token.attempts + 1 >= MAX_ATTEMPTS ? "badToken" : "wrongContact", lang));
    return;
  }
  // single use: only one of two parallel contacts can claim the token
  const claim = await db.telegramToken.updateMany({ where: { id: token.id, usedAt: null }, data: { usedAt: now } });
  if (claim.count === 0) { await reply(chatId, botText("badToken", lang)); return; }
  await db.telegramChat.update({ where: { chatId }, data: { pendingTokenId: null } });
  if (token.purpose === "GUARDIAN") {
    const phone = target.guardianPhone!;
    await db.telegramGuardian.upsert({ where: { chatId }, create: { chatId, phone, language: lang }, update: { phone, language: lang } });
    const kids = await db.user.findMany({ where: { role: "STUDENT", guardianPhone: phone, status: "ACTIVE" }, select: { fullName: true }, orderBy: { fullName: "asc" } });
    await audit({ actorId: target.id, action: "telegram.guardian.link", entityType: "User", entityId: target.id, metadata: { children: kids.length } });
    await reply(chatId, botText("guardianLinked", lang, { names: kids.map((k) => k.fullName).join(", ") }), { keyboard: { remove: true } });
    return;
  }
  await db.$transaction(async (tx) => {
    await tx.user.updateMany({ where: { telegramChatId: chatId, id: { not: target.id } }, data: { telegramChatId: null, telegramLang: null, telegramLinkedAt: null } });
    await tx.user.update({ where: { id: target.id }, data: { phoneVerifiedAt: now, telegramChatId: chatId, telegramLang: lang, telegramLinkedAt: now } });
    await audit({ actorId: target.id, action: "telegram.link", entityType: "User", entityId: target.id, metadata: { phoneVerified: true } }, tx);
  });
  await reply(chatId, botText(target.role === "STUDENT" ? "verified" : "linkedStaff", lang), { keyboard: menuKeyboard(target.role, lang), userId: target.id });
}

/** Connecting with no link or code: the person shares their OWN Telegram contact; the number must belong to an active account. A forwarded contact never works. */
async function linkByPhone(chatId: string, fromId: number | undefined, contact: { phone_number: string; user_id?: number }, lang: BotLang, now: Date) {
  if (!rateLimit(`tgphone:${chatId}`, 10, 10 * 60_000).ok) { await reply(chatId, bt("codeTooMany", lang)); return; }
  const raw = String(contact.phone_number ?? "");
  const phone = normalizeUzPhone(raw.startsWith("+") ? raw : `+${raw.replace(/\D/g, "")}`);
  if (!phone || !contactMatches({ contactUserId: contact.user_id, fromId, contactPhone: contact.phone_number, expectedPhone: phone })) { await reply(chatId, botText("wrongContact", lang)); return; }
  const user = await db.user.findUnique({ where: { phone }, select: { id: true, role: true, fullName: true, status: true, telegramChatId: true } });
  if (!user || user.status !== "ACTIVE") { await reply(chatId, bt("noAccount", lang), { keyboard: { remove: true } }); return; }
  if (user.telegramChatId && user.telegramChatId !== chatId) { await reply(chatId, bt("taken", lang)); return; } // never take over an account that is connected elsewhere
  await db.telegramChat.upsert({ where: { chatId }, create: { chatId, language: lang }, update: { language: lang } });
  await finishLink(chatId, user, lang, now, "phone");
}

async function onForgotContact(chatId: string, fromId: number | undefined, contact: { phone_number: string; user_id?: number }, lang: BotLang, now: Date) {
  await setState(chatId, "");
  const raw = String(contact.phone_number ?? "");
  const phone = normalizeUzPhone(raw.startsWith("+") ? raw : `+${raw.replace(/\D/g, "")}`);
  if (!phone || !contactMatches({ contactUserId: contact.user_id, fromId, contactPhone: contact.phone_number, expectedPhone: phone })) { await reply(chatId, botText("wrongContact", lang), { keyboard: { remove: true } }); return; }
  if (!rateLimit(`reset:phone:${phone}`, 3, 10 * 60_000).ok) { await reply(chatId, bt("codeTooMany", lang), { keyboard: { remove: true } }); return; }
  const user = await db.user.findUnique({ where: { phone }, select: { id: true, status: true, telegramLang: true, preferredLocale: true } });
  if (!user || user.status !== "ACTIVE") { await reply(chatId, bt("noAccount", lang), { keyboard: { remove: true } }); return; }
  await sendResetCode({ ...user, telegramLang: lang }, chatId, now, "bot");
  await reply(chatId, `${bt("forgotSent", lang)}${appUrl() ? `\n${appUrl()}/${lang}/forgot-password` : ""}`, { keyboard: { remove: true } });
}

// ---------------------------------------------------------------- the menu
async function onMenu(actor: Actor, chatId: string, key: MenuKey, now: Date) {
  const kb = menuKeyboard(actor.role, actor.lang);
  await clearState(chatId);
  if (key === "u_lang") { await reply(chatId, bt("chooseLang", actor.lang), { keyboard: LANG_KB, userId: actor.id }); return; }
  if (key === "u_settings") return showPrefs(actor, chatId);
  if (key === "u_forgot") {
    const u = await db.user.findUnique({ where: { id: actor.id }, select: { id: true, telegramLang: true, preferredLocale: true } });
    if (!u || !rateLimit(`reset:phone:${actor.id}`, 3, 10 * 60_000).ok) { await reply(chatId, bt("forgotFail", actor.lang), { keyboard: kb }); return; }
    await sendResetCode(u, chatId, now, "bot");
    await reply(chatId, `${bt("forgotSent", actor.lang)}${appUrl() ? `\n${appUrl()}/${actor.lang}/forgot-password` : ""}`, { keyboard: kb, userId: actor.id });
    return;
  }
  if (key === "m_receipt") return startReceipt(actor, chatId);
  if (key === "a_receipts") return showQueue(actor, chatId);
  const text = await menuView(actor, key, now);
  await reply(chatId, text ?? bt("unknown", actor.lang), { keyboard: kb, userId: actor.id });
}

// ---------------------------------------------------------------- notification settings (same switches as "My notifications" on the website)
async function typeLabel(lang: BotLang, type: string): Promise<string> {
  const m = (await import(`../../messages/${lang}.json`)).default as { tg?: { prefs?: { types?: Record<string, string> } } };
  return m.tg?.prefs?.types?.[type] ?? type;
}
async function showPrefs(actor: Actor, chatId: string) {
  const types = prefTypesFor(actor.role);
  const off = new Set((await db.notificationPref.findMany({ where: { userId: actor.id, telegram: false, type: { in: types } }, select: { type: true } })).map((p) => p.type));
  const s = await getNotifySettings();
  const rows = await Promise.all(types.map(async (t) => [{ text: `${off.has(t) ? bt("prefOff", actor.lang) : bt("prefOn", actor.lang)} ${await typeLabel(actor.lang, t)}`, data: `pref:${t}` }]));
  const quiet = s.quietEnabled ? bt("prefsQuiet", actor.lang, { s: s.quietStart, e: s.quietEnd }) : bt("prefsNoQuiet", actor.lang);
  await reply(chatId, `${bt("prefsTitle", actor.lang)}\n\n${quiet}`, { keyboard: { inline: rows }, userId: actor.id });
}

// ---------------------------------------------------------------- receipts: sending
async function startReceipt(actor: Actor, chatId: string) {
  const kids = await studentsOf(actor);
  if (kids.length === 0) { await reply(chatId, bt("noKids", actor.lang), { keyboard: menuKeyboard(actor.role, actor.lang) }); return; }
  if (kids.length > 1) { await reply(chatId, bt("rcWho", actor.lang), { keyboard: { inline: kids.map((k) => [{ text: k.fullName, data: `rcs:${k.id}` }]) }, userId: actor.id }); return; }
  await setState(chatId, "receipt.photo", { studentId: kids[0]!.id });
  await reply(chatId, bt("rcPhoto", actor.lang), { keyboard: cancelKeyboard(actor.lang), userId: actor.id });
}
async function onFile(chatId: string, msg: NonNullable<TgUpdate["message"]>, _now: Date) {
  void _now;
  const actor = await actorOf(chatId);
  if (!actor) { await reply(chatId, bt("notLinked", await langOf(chatId, msg.from?.language_code))); return; }
  const st = await getState(chatId);
  if (st.state !== "receipt.photo" || !st.data.studentId) { await reply(chatId, bt("unknown", actor.lang), { keyboard: menuKeyboard(actor.role, actor.lang) }); return; }
  const fileId = msg.photo?.length ? msg.photo[msg.photo.length - 1]!.file_id : msg.document?.file_id;
  const mime = msg.document?.mime_type ?? "image/jpeg";
  const okType = !!msg.photo?.length || mime === "application/pdf" || mime.startsWith("image/");
  const buf = fileId && okType ? await downloadFile(fileId) : null;
  const ext = buf ? sniffAttachment(buf) : null; // the real type comes from the bytes
  if (!buf || !ext) { await reply(chatId, bt("rcBadFile", actor.lang), { keyboard: cancelKeyboard(actor.lang) }); return; }
  const tmp = `rt/${randomUUID()}.${ext}`;
  await storage.put(tmp, buf);
  await setState(chatId, "receipt.amount", { studentId: st.data.studentId, tmp });
  await reply(chatId, bt("rcAmount", actor.lang), { keyboard: cancelKeyboard(actor.lang), userId: actor.id });
}
const parseAmount = (t: string): number | null => { const d = t.replace(/[\s,.'’ʻʼ]/g, "").replace(/(so'?m|сум|uzs)$/i, ""); return /^\d{1,10}$/.test(d) ? Number(d) : null; };
async function onAmount(actor: Actor, chatId: string, text: string, data: StateData) {
  const n = parseAmount(text);
  if (n === null || n < 1_000 || n > 100_000_000) { await reply(chatId, bt("rcBadAmount", actor.lang), { keyboard: cancelKeyboard(actor.lang) }); return; }
  await setState(chatId, "receipt.month", { ...data, amount: n });
  const months = monthOptions(localDateKey(getNow()));
  const cur = localDateKey(getNow()).slice(0, 7), i = months.indexOf(cur);
  const pick = [months[i - 1], months[i], months[i + 1]].filter((x): x is string => !!x);
  await reply(chatId, bt("rcMonth", actor.lang), { keyboard: { inline: [pick.map((m) => ({ text: m, data: `rcm:${m}` }))] }, userId: actor.id });
}
async function finishReceipt(actor: Actor, chatId: string, month: string, now: Date) {
  const st = await getState(chatId);
  if (st.state !== "receipt.month" || !st.data.studentId || !st.data.tmp || !st.data.amount) return;
  const kb = menuKeyboard(actor.role, actor.lang);
  if (!monthOptions(localDateKey(now)).includes(month)) return;
  const buf = await storage.get(st.data.tmp);
  const r = buf ? await submitReceipt({ id: actor.id, role: actor.role }, { studentId: st.data.studentId, amount: st.data.amount, paidOn: localDateKey(now), forMonth: month, note: "" }, buf, "TELEGRAM", now) : null;
  const amount = st.data.amount;
  await clearState(chatId);
  if (r?.ok) { await reply(chatId, bt("rcSent", actor.lang, { amount: money(amount), cur: bt("som", actor.lang), month }), { keyboard: kb, userId: actor.id }); return; }
  const why = (r && !r.ok ? pairs(BT.rcWhy[actor.lang])[r.code] : undefined) ?? "—";
  await reply(chatId, bt("rcFail", actor.lang, { why }), { keyboard: kb, userId: actor.id });
}

// ---------------------------------------------------------------- receipts: the admin's side
async function showQueue(actor: Actor, chatId: string) {
  if (!can(actor as never, "receipt:review")) { await reply(chatId, bt("adminOnly", actor.lang), { keyboard: menuKeyboard(actor.role, actor.lang) }); return; }
  const total = await db.paymentReceipt.count({ where: { status: "PENDING" } });
  if (total === 0) { await reply(chatId, bt("receiptsNone", actor.lang), { keyboard: menuKeyboard(actor.role, actor.lang) }); return; }
  await reply(chatId, bt("receiptsHead", actor.lang, { n: total }), { keyboard: menuKeyboard(actor.role, actor.lang), userId: actor.id });
  for (const r of await db.paymentReceipt.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" }, take: 5, select: { id: true } })) await sendReceiptCard(chatId, r.id, actor.lang, actor.id);
}
async function onRejectReason(actor: Actor, chatId: string, text: string, data: StateData, now: Date) {
  if (!data.id) { await clearState(chatId); return; }
  const r = await rejectReceipt({ id: actor.id, role: actor.role }, data.id, text, now);
  if (!r.ok && r.code === "invalid") { await reply(chatId, bt("rcBadReason", actor.lang), { keyboard: cancelKeyboard(actor.lang) }); return; }
  await clearState(chatId);
  if (data.mid) await clearButtons(chatId, data.mid);
  await reply(chatId, r.ok ? bt("rcRejected", actor.lang) : r.code === "already" ? bt("rcAlready", actor.lang) : bt("rcErr", actor.lang, { why: r.code }), { keyboard: menuKeyboard(actor.role, actor.lang), userId: actor.id });
}

// ---------------------------------------------------------------- inline buttons
async function onCallback(cb: NonNullable<TgUpdate["callback_query"]>, now: Date) {
  await answerCallback(cb.id);
  const chatId = String(cb.message?.chat.id ?? cb.from.id), data = cb.data ?? "", mid = cb.message?.message_id;
  const lang = /^lang:(en|uz|ru)$/.exec(data)?.[1];
  if (lang && isBotLang(lang)) { await setLanguage(chatId, lang); return; }
  const actor = await actorOf(chatId);
  if (!actor) { await reply(chatId, bt("notLinked", await langOf(chatId))); return; }

  const pref = /^pref:([A-Z_]+)$/.exec(data)?.[1];
  if (pref) {
    if (!prefTypesFor(actor.role).includes(pref as never)) return; // only the switches this role has on the website
    const cur = await db.notificationPref.findUnique({ where: { userId_type: { userId: actor.id, type: pref } } });
    await db.notificationPref.upsert({ where: { userId_type: { userId: actor.id, type: pref } }, create: { userId: actor.id, type: pref, telegram: false }, update: { telegram: !(cur ? cur.telegram : true) } });
    await showPrefs(actor, chatId);
    return;
  }
  const child = /^rcs:([\w-]+)$/.exec(data)?.[1];
  if (child) {
    if (!(await studentsOf(actor)).some((k) => k.id === child)) return; // a parent can only pick a linked child
    await setState(chatId, "receipt.photo", { studentId: child });
    await reply(chatId, bt("rcPhoto", actor.lang), { keyboard: cancelKeyboard(actor.lang), userId: actor.id });
    return;
  }
  const month = /^rcm:(\d{4}-\d{2})$/.exec(data)?.[1];
  if (month) { await finishReceipt(actor, chatId, month, now); return; }

  const dec = /^rc:(ok|no):([\w-]+)$/.exec(data);
  if (dec) {
    if (!can(actor as never, "receipt:review")) { await reply(chatId, bt("adminOnly", actor.lang)); return; }
    const id = dec[2]!;
    if (dec[1] === "no") { await setState(chatId, "reject.reason", { id, mid }); await reply(chatId, bt("rcReason", actor.lang), { keyboard: cancelKeyboard(actor.lang), userId: actor.id }); return; }
    const r = await approveReceipt({ id: actor.id, role: actor.role }, id, {}, now);
    if (mid) await clearButtons(chatId, mid);
    await reply(chatId, r.ok ? bt("rcApproved", actor.lang, { no: r.receiptNo }) : r.code === "already" ? bt("rcAlready", actor.lang) : bt("rcErr", actor.lang, { why: r.code }), { keyboard: menuKeyboard(actor.role, actor.lang), userId: actor.id });
  }
}
export { BOT_LANGS };
