import "server-only";
import { getStudentBilling } from "./billing-views";
import { bt, money } from "./bot-texts";
import { db } from "./db";
import { getNow } from "./now";
import { reply } from "./outbox";
import { storage } from "./storage";
import { isBotLang, type BotLang } from "./telegram-core";

/** One receipt as the admin sees it in Telegram: the picture / PDF, the facts, the student's debt and the two buttons. */
export async function sendReceiptCard(chatId: string, receiptId: string, lang: BotLang, userId?: string | null): Promise<boolean> {
  const r = await db.paymentReceipt.findUnique({ where: { id: receiptId }, select: { id: true, status: true, amount: true, paidOn: true, forMonth: true, note: true, filePath: true, mime: true, studentId: true, student: { select: { fullName: true } }, submittedBy: { select: { fullName: true } } } });
  if (!r || r.status !== "PENDING") return false;
  const debt = (await getStudentBilling(r.studentId, getNow())).totalOutstanding;
  const text = bt("rcAdmin", lang, { student: r.student.fullName, amount: money(r.amount), cur: bt("som", lang), month: r.forMonth, date: r.paidOn, by: r.submittedBy.fullName, debt: money(debt), note: r.note ? `\n📝 ${r.note}` : "" });
  const data = await storage.get(r.filePath);
  await reply(chatId, text, {
    userId, key: "RECEIPT_SUBMITTED", file: data ? { data, mime: r.mime } : undefined,
    keyboard: { inline: [[{ text: bt("rcOk", lang), data: `rc:ok:${r.id}` }, { text: bt("rcNo", lang), data: `rc:no:${r.id}` }]] },
  });
  return true;
}

/** A new receipt reaches every admin who connected Telegram, with approve / reject buttons. */
export async function sendReceiptToAdmins(receiptId: string): Promise<number> {
  const admins = await db.user.findMany({ where: { role: "ADMIN", status: "ACTIVE", telegramChatId: { not: null } }, select: { id: true, telegramChatId: true, telegramLang: true } });
  let n = 0;
  for (const a of admins) if (a.telegramChatId && (await sendReceiptCard(a.telegramChatId, receiptId, isBotLang(a.telegramLang) ? a.telegramLang : "uz", a.id))) n++;
  return n;
}
