import "server-only";

/**
 * The ONLY place that talks to Telegram. With TELEGRAM_BOT_TOKEN set it calls the real Bot API (plain fetch); without a token it is a
 * simulator: nothing leaves the machine, sends report SIMULATED and the admin "Telegram simulator" page drives the bot.
 * The token is read here and never logged or put into error messages.
 */
export type SendResult = { status: "SENT" | "SIMULATED" | "FAILED"; error?: string; blocked?: boolean };
export interface Keyboard { reply?: { text: string; requestContact?: boolean }[][]; inline?: { text: string; data?: string; url?: string }[][]; remove?: boolean; /** keep the reply keyboard on screen (the role menu) */ persistent?: boolean }
export interface TgUpdate {
  update_id?: number;
  message?: {
    message_id?: number; from?: { id: number; language_code?: string }; chat: { id: number }; text?: string; contact?: { phone_number: string; user_id?: number };
    /** receipts: a photo (several sizes, the last is the biggest) or a document (PDF / image sent as a file) */
    photo?: { file_id: string; file_size?: number }[]; document?: { file_id: string; mime_type?: string; file_size?: number }; caption?: string;
  };
  callback_query?: { id: string; from: { id: number }; data?: string; message?: { message_id?: number; chat: { id: number } } };
}

const token = () => (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
export const isSimulated = () => token() === "";
export const botUsername = () => (process.env.TELEGRAM_BOT_USERNAME ?? "").replace(/^@/, "").trim() || (isSimulated() ? "ziyora_dev_bot" : "");
export const telegramMode = (): "webhook" | "polling" => (process.env.TELEGRAM_MODE === "webhook" ? "webhook" : "polling");
/** Deep link that starts the bot with a one-time token. */
export const deepLink = (raw: string) => `https://t.me/${botUsername()}?start=${raw}`;
/** Whether the Telegram features can work at all (a bot to talk to); used so a missing bot never locks anybody out. */
export const botAvailable = () => !isSimulated() ? botUsername() !== "" : process.env.NODE_ENV !== "production";

async function api<T>(method: string, body: unknown): Promise<{ ok: boolean; result?: T; error_code?: number; description?: string }> {
  const r = await fetch(`https://api.telegram.org/bot${token()}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  return (await r.json().catch(() => ({ ok: false, description: "bad response" }))) as { ok: boolean; result?: T; error_code?: number; description?: string };
}
function markup(k?: Keyboard) {
  if (!k) return undefined;
  if (k.remove) return { remove_keyboard: true };
  if (k.inline) return { inline_keyboard: k.inline.map((r) => r.map((b) => (b.url ? { text: b.text, url: b.url } : { text: b.text, callback_data: b.data }))) };
  if (k.reply) return { keyboard: k.reply.map((r) => r.map((b) => ({ text: b.text, request_contact: b.requestContact }))), resize_keyboard: true, one_time_keyboard: !k.persistent, is_persistent: !!k.persistent };
  return undefined;
}

export async function sendMessage(chatId: string, text: string, keyboard?: Keyboard): Promise<SendResult> {
  if (isSimulated()) return { status: "SIMULATED" };
  try {
    const r = await api("sendMessage", { chat_id: /^-?\d+$/.test(chatId) ? Number(chatId) : chatId, text, reply_markup: markup(keyboard), disable_web_page_preview: true });
    if (r.ok) return { status: "SENT" };
    return { status: "FAILED", error: `telegram ${r.error_code ?? ""} ${String(r.description ?? "").slice(0, 120)}`.trim(), blocked: r.error_code === 403 };
  } catch (e) { return { status: "FAILED", error: e instanceof Error ? e.name : "network" }; }
}
export async function answerCallback(id: string, text?: string): Promise<void> { if (!isSimulated()) await api("answerCallbackQuery", { callback_query_id: id, ...(text ? { text: text.slice(0, 190) } : {}) }).catch(() => undefined); }
/** Removes the buttons under a message (after an admin decided on a receipt) so it cannot be pressed twice. */
export async function clearButtons(chatId: string, messageId: number): Promise<void> { if (!isSimulated()) await api("editMessageReplyMarkup", { chat_id: Number(chatId), message_id: messageId, reply_markup: { inline_keyboard: [] } }).catch(() => undefined); }

/** Sends a photo (images) or a document (PDF) with a caption: used to put a payment receipt in front of the admins. */
export async function sendFile(chatId: string, data: Buffer, mime: string, caption: string, keyboard?: Keyboard): Promise<SendResult> {
  if (isSimulated()) return { status: "SIMULATED" };
  try {
    const isImage = mime.startsWith("image/");
    const form = new FormData();
    form.set("chat_id", chatId);
    form.set("caption", caption.slice(0, 1000));
    const m = markup(keyboard); if (m) form.set("reply_markup", JSON.stringify(m));
    form.set(isImage ? "photo" : "document", new Blob([new Uint8Array(data)], { type: mime }), isImage ? "receipt" : "receipt.pdf");
    const r = await fetch(`https://api.telegram.org/bot${token()}/${isImage ? "sendPhoto" : "sendDocument"}`, { method: "POST", body: form, signal: AbortSignal.timeout(30_000) });
    const j = (await r.json().catch(() => ({ ok: false }))) as { ok: boolean; error_code?: number; description?: string };
    return j.ok ? { status: "SENT" } : { status: "FAILED", error: `telegram ${j.error_code ?? ""} ${String(j.description ?? "").slice(0, 120)}`.trim(), blocked: j.error_code === 403 };
  } catch (e) { return { status: "FAILED", error: e instanceof Error ? e.name : "network" }; }
}

/** Files the simulator "uploaded" (file_id -> bytes), used by tests and the admin simulator page; the real bot downloads from Telegram. */
export const simulatedFiles = new Map<string, Buffer>();
/** Downloads a file a user sent to the bot (max 5 MB). Null when it is missing or too big. */
export async function downloadFile(fileId: string, maxBytes = 5 * 1024 * 1024): Promise<Buffer | null> {
  if (isSimulated()) { const b = simulatedFiles.get(fileId); return b && b.length <= maxBytes ? b : null; }
  try {
    const info = await api<{ file_path?: string; file_size?: number }>("getFile", { file_id: fileId });
    const path = info.result?.file_path;
    if (!info.ok || !path || (info.result?.file_size ?? 0) > maxBytes) return null;
    const r = await fetch(`https://api.telegram.org/file/bot${token()}/${path}`, { signal: AbortSignal.timeout(30_000) });
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    return buf.length <= maxBytes ? buf : null;
  } catch { return null; }
}
export async function getUpdates(offset: number): Promise<TgUpdate[]> {
  if (isSimulated()) return [];
  const r = await api<TgUpdate[]>("getUpdates", { offset, timeout: 25, allowed_updates: ["message", "callback_query"] }).catch(() => null);
  return r?.ok ? r.result ?? [] : [];
}
export async function setWebhook(url: string, secret: string) { return api("setWebhook", { url, secret_token: secret, allowed_updates: ["message", "callback_query"] }); }
export async function deleteWebhook() { return api("deleteWebhook", {}); }
