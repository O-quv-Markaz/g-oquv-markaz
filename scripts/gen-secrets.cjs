#!/usr/bin/env node
/**
 * Generates AUTH_SECRET, QR_SECRET and CRON_SECRET (cryptographically random, base64).
 *   pnpm gen:secrets            prints three NAME=value lines to paste into .env
 *   pnpm gen:secrets --write    fills the three values in .env, only where they are still empty (never overwrites)
 * Works the same in PowerShell, cmd, macOS and Linux (plain Node, no shell syntax).
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const NAMES = { AUTH_SECRET: 33, QR_SECRET: 36, CRON_SECRET: 24 };
const secret = (bytes) => crypto.randomBytes(bytes).toString("base64");
const file = process.env.ENV_FILE || path.join(__dirname, "..", ".env");

if (!process.argv.includes("--write")) {
  for (const [name, bytes] of Object.entries(NAMES)) console.log(`${name}="${secret(bytes)}"`);
  process.exit(0);
}
if (!fs.existsSync(file)) { console.error(`gen-secrets: ${file} not found. Create it first:  Copy-Item .env.example .env`); process.exit(1); }
let text = fs.readFileSync(file, "utf8");
const eol = text.includes("\r\n") ? "\r\n" : "\n";
const done = [], kept = [];
for (const [name, bytes] of Object.entries(NAMES)) {
  const re = new RegExp(`^${name}=(.*)$`, "m");
  const m = re.exec(text);
  const current = m ? m[1].replace(/^["']|["']\s*$/g, "").trim() : null;
  if (current) { kept.push(name); continue; } // already set: never overwrite
  const line = `${name}="${secret(bytes)}"`;
  text = m ? text.replace(re, line) : text.replace(/\s*$/, eol) + line + eol;
  done.push(name);
}
fs.writeFileSync(file, text);
console.log(done.length ? `gen-secrets: wrote ${done.join(", ")} to ${path.basename(file)}` : "gen-secrets: nothing to do");
if (kept.length) console.log(`gen-secrets: kept existing ${kept.join(", ")}`);
