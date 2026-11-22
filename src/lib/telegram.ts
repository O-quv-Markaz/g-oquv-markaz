import "server-only";

/**
 * The ONLY place that talks to Telegram. With TELEGRAM_BOT_TOKEN set it calls the real Bot API (plain fetch); without a token it is a
 * simulator: nothing leaves the machine, sends report SIMULATED and the admin "Telegram simulator" page drives the bot.
 * The token is read here and never logged or put into error messages.
 */
export type SendResult = { status: "SENT" | "SIMULATED" | "FAILED"; error?: string; blocked?: boolean };
export interface Keyboard { reply?: { text: string; requestContact?: boolean }[][]; inline?: { text: string; data: string }[][]; remove?: boolean }
export interface TgUpdate {
  update_id?: number;
  message?: { message_id?: number; from?: { id: number; language_code?: string }; chat: { id: number }; text?: string; contact?: { phone_number: string; user_id?: number } };
  callback_query?: { id: string; from: { id: number }; data?: string; message?: { chat: { id: number } } };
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
  if (k.inline) return { inline_keyboard: k.inline.map((r) => r.map((b) => ({ text: b.text, callback_data: b.data }))) };
  if (k.reply) return { keyboard: k.reply.map((r) => r.map((b) => ({ text: b.text, request_contact: b.requestContact }))), resize_keyboard: true, one_time_keyboard: true };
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
export async function answerCallback(id: string): Promise<void> { if (!isSimulated()) await api("answerCallbackQuery", { callback_query_id: id }).catch(() => undefined); }
export async function getUpdates(offset: number): Promise<TgUpdate[]> {
  if (isSimulated()) return [];
  const r = await api<TgUpdate[]>("getUpdates", { offset, timeout: 25, allowed_updates: ["message", "callback_query"] }).catch(() => null);
  return r?.ok ? r.result ?? [] : [];
}
export async function setWebhook(url: string, secret: string) { return api("setWebhook", { url, secret_token: secret, allowed_updates: ["message", "callback_query"] }); }
export async function deleteWebhook() { return api("deleteWebhook", {}); }
