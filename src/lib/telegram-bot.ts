import "server-only";
import { audit } from "./audit";
import { db } from "./db";
import { getNow } from "./now";
import { reply, unlinkChat } from "./outbox";
import { answerCallback, type Keyboard, type TgUpdate } from "./telegram";
import { BOT_LANGS, MAX_ATTEMPTS, botText, contactMatches, hashToken, isBotLang, secretState, type BotLang } from "./telegram-core";

const LANG_KB: Keyboard = { inline: [[{ text: "O‘zbekcha", data: "lang:uz" }, { text: "Русский", data: "lang:ru" }, { text: "English", data: "lang:en" }]] };
const guess = (code?: string): BotLang => (code?.startsWith("ru") ? "ru" : code?.startsWith("uz") ? "uz" : "en");

async function langOf(chatId: string, fallback?: string): Promise<BotLang> {
  const c = await db.telegramChat.findUnique({ where: { chatId }, select: { language: true } });
  return isBotLang(c?.language) ? c!.language as BotLang : guess(fallback);
}
async function askShare(chatId: string, lang: BotLang) {
  await reply(chatId, botText("shareAsk", lang), { keyboard: { reply: [[{ text: botText("shareButton", lang), requestContact: true }]] } });
}

/** One entry point for webhook, polling and the simulator. Never throws on bad input; unknown updates are ignored. */
export async function handleUpdate(update: TgUpdate, now: Date = getNow()): Promise<void> {
  const cb = update.callback_query;
  if (cb) {
    await answerCallback(cb.id);
    const chatId = String(cb.message?.chat.id ?? cb.from.id), lang = /^lang:(en|uz|ru)$/.exec(cb.data ?? "")?.[1];
    if (lang && isBotLang(lang)) await setLanguage(chatId, lang);
    return;
  }
  const msg = update.message; if (!msg) return;
  const chatId = String(msg.chat.id), from = msg.from?.id;
  if (msg.contact) return onContact(chatId, from, msg.contact, now, msg.from?.language_code);
  const text = (msg.text ?? "").trim();
  if (/^\/start(\s|$)/.test(text)) return onStart(chatId, text.split(/\s+/)[1], now, msg.from?.language_code);
  if (/^\/stop(\s|$)/.test(text)) { const lang = await langOf(chatId, msg.from?.language_code); await unlinkChat(chatId); await reply(chatId, botText("stopped", lang)); return; }
  if (/^\/language(\s|$)/.test(text)) { await reply(chatId, botText("chooseLang", "en"), { keyboard: LANG_KB }); return; }
  const lang = await langOf(chatId, msg.from?.language_code);
  await reply(chatId, `${botText("welcome", lang)}\n${botText("help", lang)}`);
}

async function setLanguage(chatId: string, lang: BotLang) {
  await db.telegramChat.upsert({ where: { chatId }, create: { chatId, language: lang }, update: { language: lang } });
  await db.user.updateMany({ where: { telegramChatId: chatId }, data: { telegramLang: lang } });
  await db.telegramGuardian.updateMany({ where: { chatId }, data: { language: lang } });
  const chat = await db.telegramChat.findUnique({ where: { chatId } });
  await reply(chatId, botText("langSet", lang));
  if (chat?.pendingTokenId) await askShare(chatId, lang); // the link flow continues after the language is chosen
}

async function onStart(chatId: string, param: string | undefined, now: Date, langCode?: string) {
  const known = await db.telegramChat.findUnique({ where: { chatId } });
  let tokenId: string | null = null;
  if (param) {
    const t = await db.telegramToken.findUnique({ where: { tokenHash: hashToken(param) } });
    if (t && secretState(t, now) === "ok") tokenId = t.id;
    else { await reply(chatId, botText("badToken", known && isBotLang(known.language) ? known.language as BotLang : guess(langCode))); return; }
  }
  const chosen = known && isBotLang(known.language);
  await db.telegramChat.upsert({ where: { chatId }, create: { chatId, language: "", pendingTokenId: tokenId }, update: { pendingTokenId: tokenId } });
  // The language is chosen on /start (once per chat; /language changes it later).
  if (!chosen) { await reply(chatId, botText("chooseLang", "en"), { keyboard: LANG_KB }); return; }
  const lang = known!.language as BotLang;
  if (tokenId) await askShare(chatId, lang); else await reply(chatId, botText("welcome", lang));
}

async function onContact(chatId: string, fromId: number | undefined, contact: { phone_number: string; user_id?: number }, now: Date, langCode?: string) {
  const chat = await db.telegramChat.findUnique({ where: { chatId } });
  const lang = await langOf(chatId, langCode);
  const token = chat?.pendingTokenId ? await db.telegramToken.findUnique({ where: { id: chat.pendingTokenId } }) : null;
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
  await reply(chatId, botText(target.role === "STUDENT" ? "verified" : "linkedStaff", lang), { keyboard: { remove: true }, userId: target.id });
}
export { BOT_LANGS };
