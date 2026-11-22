import "server-only";
import { deleteWebhook, getUpdates, isSimulated, telegramMode } from "./telegram";
import { handleUpdate } from "./telegram-bot";

/** Local-development worker: long-polls getUpdates (no public URL needed). Runs only with a token, TELEGRAM_MODE=polling and NODE_ENV=development. */
export function startPolling() {
  const g = globalThis as { __tgPolling?: boolean };
  if (g.__tgPolling || isSimulated() || telegramMode() !== "polling" || process.env.NODE_ENV !== "development") return;
  g.__tgPolling = true;
  void (async () => {
    await deleteWebhook().catch(() => undefined); // getUpdates does not work while a webhook is set
    let offset = 0;
    for (;;) {
      const updates = await getUpdates(offset);
      for (const u of updates) { offset = Math.max(offset, (u.update_id ?? 0) + 1); await handleUpdate(u).catch(() => undefined); }
      if (updates.length === 0) await new Promise((r) => setTimeout(r, 1000));
    }
  })();
}
