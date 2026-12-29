#!/usr/bin/env node
/**
 * Checks the Gemini setup of the picture story, step by step, and prints what Gemini answers (status code, text or error).
 *   node scripts/check-gemini.mjs            (run from the project root; reads GEMINI_API_KEY, GEMINI_MODEL and GEMINI_FALLBACK_MODEL from .env)
 * Both models are checked: the main one and the fallback that is used when the main one answers 503 / 429.
 * The key is never printed. Needs Node 20.12+.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const envFile = path.join(root, ".env");
if (fs.existsSync(envFile)) { try { process.loadEnvFile(envFile); } catch { /* the variables may be set in the shell */ } }

// the same default as src/lib/picture-ai.ts (GEMINI_DEFAULT_MODEL); a test keeps the two equal
const DEFAULT_MODEL = "gemini-3.5-flash";
const DEFAULT_FALLBACK_MODEL = "gemini-3.5-flash-lite";
const key = process.env.GEMINI_API_KEY;
const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
const fallbackModel = process.env.GEMINI_FALLBACK_MODEL?.trim() || DEFAULT_FALLBACK_MODEL;
const base = process.env.GEMINI_API_BASE || "https://generativelanguage.googleapis.com"; // only for trying the script against a fake server
const clean = (t) => String(t).split(key ?? "\u0000").join("[key]").replace(/AIza[0-9A-Za-z_-]{20,}/g, "[key]").replace(/\s+/g, " ").trim().slice(0, 500);

console.log(`Model:   ${model}${process.env.GEMINI_MODEL?.trim() ? " (from GEMINI_MODEL)" : " (default)"}`);
console.log(`Fallback: ${fallbackModel}${process.env.GEMINI_FALLBACK_MODEL?.trim() ? " (from GEMINI_FALLBACK_MODEL)" : " (default)"}${fallbackModel === model ? "  (same as the main model: no real fallback)" : ""}`);
if (!key) { console.log("Key:     NOT SET. Put GEMINI_API_KEY=... into .env"); process.exit(1); }
console.log(`Key:     set (${key.length} characters, not shown)`);

let failed = 0;
async function call(label, url, init) {
  let res;
  try { res = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) }); }
  catch (e) { console.log(`${label}\n  NO ANSWER: ${clean(e instanceof Error ? `${e.name}: ${e.message}` : e)}`); failed++; return null; }
  const raw = await res.text();
  let json = null; try { json = JSON.parse(raw); } catch { /* shown as text */ }
  if (!res.ok) {
    const er = json?.error;
    console.log(`${label}\n  HTTP ${res.status}${er?.status ? ` ${er.status}` : ""}\n  error: ${clean(er?.message ?? raw)}\n  ${hint(res.status, er?.status ?? "", er?.message ?? raw)}`);
    failed++; return null;
  }
  return { status: res.status, json, raw };
}
function hint(status, apiStatus, message) {
  const m = `${apiStatus} ${message}`;
  if (status === 429 || /RESOURCE_EXHAUSTED/i.test(m)) return "meaning: the quota is used up (wait, or use another key/model)";
  if (status === 401 || status === 403 || /API_KEY_INVALID|api key not valid|PERMISSION_DENIED/i.test(m)) return "meaning: the key is wrong, expired or has no access to this model";
  if (status === 404 || /not found|not supported for generateContent/i.test(m)) return "meaning: the model name is wrong or not available for this key (check GEMINI_MODEL / GEMINI_FALLBACK_MODEL)";
  if (status === 413 || /too large|payload/i.test(m)) return "meaning: the request is too large";
  if (status === 400) return "meaning: the request format was refused (read the error text above)";
  return "meaning: Gemini side problem or the model is busy (503); the program then uses the fallback model";
}
const headers = { "content-type": "application/json", "x-goog-api-key": key };
const textOf = (j) => j?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim() ?? "";

// a tiny solid-colour PNG made here, without any package
function crc32(buf) { let c, crc = ~0; for (let n = 0; n < buf.length; n++) { c = (crc ^ buf[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return ~crc >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); }
function solidPng(w, h, [r, g, b]) {
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => [r, g, b]).flat())]);
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), chunk("IEND", Buffer.alloc(0))]);
}

async function checkModel(model, role) {
  const before = failed;
  console.log(`\n===== ${role}: ${model} =====`);
  const gen = `${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  // 1. does the model exist for this key?
  const info = await call("1. Model lookup (GET models/" + model + ")", `${base}/v1beta/models/${encodeURIComponent(model)}`, { headers });
  if (info) console.log(`1. Model lookup\n  HTTP ${info.status} OK, methods: ${(info.json?.supportedGenerationMethods ?? []).join(", ") || "(not listed)"}`);

  // 2. plain text request, the same way the code asks (JSON answer)
  const t = await call("2. Text request", gen, { method: "POST", headers, body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: 'Reply with this JSON and nothing else: {"ok": true}' }] }], generationConfig: { responseMimeType: "application/json", temperature: 0 } }) });
  if (t) console.log(`2. Text request\n  HTTP ${t.status} OK\n  answer: ${clean(textOf(t.json)) || "(empty)"}`);

  // 3. vision: a small picture that is plain red
  const png = solidPng(64, 64, [220, 30, 30]);
  const v = await call("3. Vision request (64x64 red picture)", gen, { method: "POST", headers, body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: 'What colour is the whole picture? Reply as JSON: {"colour": "<one word>"}' }, { text: "Picture 1:" }, { inline_data: { mime_type: "image/png", data: png.toString("base64") } }] }], generationConfig: { responseMimeType: "application/json", temperature: 0 } }) });
  if (v) {
    const a = clean(textOf(v.json));
    console.log(`3. Vision request\n  HTTP ${v.status} OK\n  answer: ${a || "(empty)"}\n  ${/red/i.test(a) ? "the model SEES pictures" : "the model answered, but not 'red': check the answer above"}`);
  }
  console.log(failed === before ? `  -> ${role} OK` : `  -> ${role}: ${failed - before} step(s) failed`);
  return failed === before;
}
const mainOk = await checkModel(model, "MAIN model");
const fallbackOk = fallbackModel === model ? mainOk : await checkModel(fallbackModel, "FALLBACK model");
console.log(`\nSummary: main ${mainOk ? "OK" : "FAILED"}, fallback ${fallbackOk ? "OK" : "FAILED"}${mainOk && !fallbackOk ? " (the main model works, but there is no working fallback)" : ""}${!mainOk && fallbackOk ? " (the fallback works, so the program would still answer)" : ""}`);

console.log(failed === 0 ? "All steps passed on both models." : `${failed} step(s) failed, see above.`);
process.exit(failed === 0 ? 0 : 1);
