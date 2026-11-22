/** Registers (or removes with --delete) the Telegram webhook: node --env-file=.env scripts/telegram-webhook.cjs https://your.domain  (uses APP_URL when no argument). */
const token = (process.env.TELEGRAM_BOT_TOKEN || "").trim(), secret = process.env.TELEGRAM_WEBHOOK_SECRET || "";
const base = (process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : process.env.APP_URL || "").replace(/\/$/, "");
(async () => {
  if (!token) { console.error("TELEGRAM_BOT_TOKEN is empty (simulator mode): nothing to register."); process.exit(1); }
  const call = async (m, body) => (await fetch(`https://api.telegram.org/bot${token}/${m}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  if (process.argv.includes("--delete")) { const r = await call("deleteWebhook", {}); console.log(r.ok ? "webhook removed" : "failed: " + r.description); return; }
  if (secret.length < 16) { console.error("Set TELEGRAM_WEBHOOK_SECRET (16+ characters) first."); process.exit(1); }
  if (!/^https:\/\//.test(base)) { console.error("Pass the public https:// base URL (or set APP_URL)."); process.exit(1); }
  const r = await call("setWebhook", { url: `${base}/api/telegram/webhook`, secret_token: secret, allowed_updates: ["message", "callback_query"] });
  console.log(r.ok ? `webhook set to ${base}/api/telegram/webhook` : "failed: " + r.description);
})();
