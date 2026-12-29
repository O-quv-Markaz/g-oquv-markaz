import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GEMINI_DEFAULT_MODEL, GEMINI_FALLBACK_DEFAULT_MODEL, TRIES_PER_MODEL, aiTiming, classifyGemini, cleanGeminiText, geminiFallbackModel, geminiModel, generateVariants, ocrWordList } from "./picture-ai";

const KEY = "AIzaSyTESTTESTTESTTESTTESTTESTTEST12";
const err = (status: number, apiStatus: string, message: string) => new Response(JSON.stringify({ error: { code: status, message, status: apiStatus } }), { status });
const pics = [Buffer.from("jpeg")];
let logged: string[] = [];

beforeEach(() => { process.env.GEMINI_API_KEY = KEY; delete process.env.GEMINI_MODEL; delete process.env.GEMINI_FALLBACK_MODEL; aiTiming.waitMs = 0; logged = []; vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => { logged.push(a.join(" ")); }); });
afterEach(() => { vi.restoreAllMocks(); });

describe("what a Gemini error means", () => {
  it("tells the five reasons apart", () => {
    expect(classifyGemini(400, "INVALID_ARGUMENT", "API key not valid. Please pass a valid API key.")).toBe("badKey");
    expect(classifyGemini(403, "PERMISSION_DENIED", "The caller does not have permission")).toBe("badKey");
    expect(classifyGemini(404, "NOT_FOUND", "models/gemini-9 is not found for API version v1beta")).toBe("modelNotFound");
    expect(classifyGemini(429, "RESOURCE_EXHAUSTED", "Quota exceeded")).toBe("quota");
    expect(classifyGemini(413, "", "Request payload size exceeds the limit")).toBe("tooLarge");
    expect(classifyGemini(400, "INVALID_ARGUMENT", "Request payload size exceeds the limit: 20971520 bytes")).toBe("tooLarge");
    expect(classifyGemini(400, "INVALID_ARGUMENT", "Invalid JSON payload received. Unknown name \"foo\"")).toBe("badRequest");
    expect(classifyGemini(503, "UNAVAILABLE", "The model is overloaded")).toBe("server");
  });
  it("never lets a key through", () => {
    expect(cleanGeminiText(`bad key ${KEY} here`)).toBe("bad key [key] here");
    expect(cleanGeminiText("key=AIzaSyABCDEFGHIJKLMNOPQRSTUVWXYZ0123456 x")).not.toContain("AIza");
    expect(cleanGeminiText("a\n\n  b")).toBe("a b");
  });
});

describe("the models that are used", () => {
  it("the main model is gemini-3.5-flash and the fallback gemini-3.5-flash-lite unless GEMINI_MODEL / GEMINI_FALLBACK_MODEL say otherwise; the check script has the same defaults", () => {
    expect(GEMINI_DEFAULT_MODEL).toBe("gemini-3.5-flash"); expect(geminiModel()).toBe("gemini-3.5-flash");
    expect(GEMINI_FALLBACK_DEFAULT_MODEL).toBe("gemini-3.5-flash-lite"); expect(geminiFallbackModel()).toBe("gemini-3.5-flash-lite");
    process.env.GEMINI_MODEL = "gemini-x"; process.env.GEMINI_FALLBACK_MODEL = "gemini-y";
    expect(geminiModel()).toBe("gemini-x"); expect(geminiFallbackModel()).toBe("gemini-y");
    process.env.GEMINI_MODEL = "  "; process.env.GEMINI_FALLBACK_MODEL = ""; // empty values in .env mean "use the default"
    expect(geminiModel()).toBe("gemini-3.5-flash"); expect(geminiFallbackModel()).toBe("gemini-3.5-flash-lite");
    const script = fs.readFileSync(path.join(__dirname, "..", "..", "scripts", "check-gemini.mjs"), "utf8");
    expect(script).toContain(`const DEFAULT_MODEL = "${GEMINI_DEFAULT_MODEL}"`); expect(script).toContain(`const DEFAULT_FALLBACK_MODEL = "${GEMINI_FALLBACK_DEFAULT_MODEL}"`);
  });
  it(".env.example names both variables with no value", () => {
    const env = fs.readFileSync(path.join(__dirname, "..", "..", ".env.example"), "utf8");
    expect(env).toMatch(/^GEMINI_MODEL=$/m); expect(env).toMatch(/^GEMINI_FALLBACK_MODEL=$/m);
  });
});

const item = { index: 0, sentence: "Tom arrived.", words: ["arrive"] };
const opt = (kind: string, k: number) => ({ kind, text: `variant ${k}`, imagePrompt: `scene ${k}`, note: kind === "CORRECT" ? "" : `differs in ${kind.toLowerCase()}` });
const answer = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ character: "A boy in a red cap", items: [{ index: 0, question: "Which picture?", scenePrompt: "big scene", options: [opt("CORRECT", 1), opt("PLACE", 2), opt("TIME", 3), opt("ACTION", 4)] }] }) }] } }] }), { status: 200 });
/** A fake Gemini: `plan` says what each model answers, in turn (the last answer repeats). Returns the model of every request. */
function fake(plan: Record<string, (() => Response)[]>) {
  const calls: string[] = [], n: Record<string, number> = {};
  const f = vi.fn(async (url: string) => {
    const model = decodeURIComponent(/models\/([^:]+):/.exec(String(url))![1]!); calls.push(model);
    const list = plan[model] ?? [answer]; const i = Math.min(n[model] ?? 0, list.length - 1); n[model] = (n[model] ?? 0) + 1;
    return list[i]!();
  });
  return { f: f as unknown as typeof fetch, calls };
}
const busy = () => err(503, "UNAVAILABLE", "This model is currently experiencing high demand.");

describe("the fallback model", () => {
  let info: string[] = [];
  beforeEach(() => { info = []; vi.spyOn(console, "info").mockImplementation((...a: unknown[]) => { info.push(a.join(" ")); }); vi.spyOn(console, "warn").mockImplementation((...a: unknown[]) => { logged.push(a.join(" ")); }); });

  it("the main model answers: one request, the model is named in the log and in the result", async () => {
    const x = fake({}); const r = await generateVariants("story", [item], x.f);
    expect(r).toMatchObject({ ok: true, model: "gemini-3.5-flash", fallback: false }); expect(x.calls).toEqual(["gemini-3.5-flash"]);
    expect(info.join("\n")).toContain("model=gemini-3.5-flash");
  });
  it("503 on the main model twice: the fallback model is asked and its name is logged and returned", async () => {
    const x = fake({ "gemini-3.5-flash": [busy] }); const r = await generateVariants("story", [item], x.f);
    expect(r).toMatchObject({ ok: true, model: "gemini-3.5-flash-lite", fallback: true });
    expect(x.calls).toEqual(["gemini-3.5-flash", "gemini-3.5-flash", "gemini-3.5-flash-lite"]);
    expect(logged.join("\n")).toContain("trying the fallback model=gemini-3.5-flash-lite"); expect(info.join("\n")).toContain("model=gemini-3.5-flash-lite (fallback) after 3 requests");
  });
  it("a second try on the same model can still succeed (then the fallback is not needed)", async () => {
    const x = fake({ "gemini-3.5-flash": [busy, answer] }); const r = await generateVariants("story", [item], x.f);
    expect(r).toMatchObject({ ok: true, model: "gemini-3.5-flash", fallback: false }); expect(x.calls).toEqual(["gemini-3.5-flash", "gemini-3.5-flash"]);
  });
  it("429 (quota) also moves to the fallback model", async () => {
    const x = fake({ "gemini-3.5-flash": [() => err(429, "RESOURCE_EXHAUSTED", "Quota exceeded")] }); const r = await generateVariants("story", [item], x.f);
    expect(r).toMatchObject({ ok: true, fallback: true, model: "gemini-3.5-flash-lite" }); expect(x.calls.filter((m) => m === "gemini-3.5-flash")).toHaveLength(TRIES_PER_MODEL);
  });
  it("a DAILY quota is not asked again on the same model: straight to the fallback (the quota is not wasted)", async () => {
    const daily = () => new Response(JSON.stringify({ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "You exceeded your current quota", details: [{ violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] }] } }), { status: 429 });
    const x = fake({ "gemini-3.5-flash": [daily] }); await generateVariants("story", [item], x.f);
    expect(x.calls).toEqual(["gemini-3.5-flash", "gemini-3.5-flash-lite"]);
  });
  it("both models busy: at most 2 tries on each, 4 requests in all, then the error (with the reason) is shown", async () => {
    const x = fake({ "gemini-3.5-flash": [busy], "gemini-3.5-flash-lite": [busy] }); const r = await generateVariants("story", [item], x.f);
    expect(r).toMatchObject({ ok: false, code: "http", kind: "server" }); expect(x.calls).toEqual(["gemini-3.5-flash", "gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-3.5-flash-lite"]);
    expect(!r.ok && r.message).toContain("HTTP 503"); expect(logged.join("\n")).toContain("failed on gemini-3.5-flash and gemini-3.5-flash-lite after 4 requests");
  });
  it("both models out of quota: reported as quota, still 4 requests at most", async () => {
    const q = () => err(429, "RESOURCE_EXHAUSTED", "Quota exceeded"); const x = fake({ "gemini-3.5-flash": [q], "gemini-3.5-flash-lite": [q] });
    expect(await generateVariants("story", [item], x.f)).toMatchObject({ ok: false, code: "quota" }); expect(x.calls).toHaveLength(4);
  });
  it("a wrong key, a too large or a refused request stop at once: the fallback would fail the same way", async () => {
    for (const bad of [() => err(400, "INVALID_ARGUMENT", "API key not valid. Please pass a valid API key."), () => err(413, "", "Request payload size exceeds the limit"), () => err(400, "INVALID_ARGUMENT", "Invalid JSON payload received.")]) {
      const x = fake({ "gemini-3.5-flash": [bad] }); await generateVariants("story", [item], x.f); expect(x.calls).toEqual(["gemini-3.5-flash"]);
    }
  });
  it("a model name that does not exist for the key (404) goes straight to the fallback, without a second try", async () => {
    const x = fake({ "gemini-3.5-flash": [() => err(404, "NOT_FOUND", "models/gemini-3.5-flash is not found")] }); const r = await generateVariants("story", [item], x.f);
    expect(r).toMatchObject({ ok: true, fallback: true }); expect(x.calls).toEqual(["gemini-3.5-flash", "gemini-3.5-flash-lite"]);
  });
  it("the names come from GEMINI_MODEL and GEMINI_FALLBACK_MODEL; the same name twice is asked only twice", async () => {
    process.env.GEMINI_MODEL = "my-main"; process.env.GEMINI_FALLBACK_MODEL = "my-backup";
    const x = fake({ "my-main": [busy] }); const r = await generateVariants("story", [item], x.f);
    expect(r).toMatchObject({ ok: true, model: "my-backup" }); expect(x.calls).toEqual(["my-main", "my-main", "my-backup"]);
    process.env.GEMINI_FALLBACK_MODEL = "my-main"; const y = fake({ "my-main": [busy] }); await generateVariants("story", [item], y.f); expect(y.calls).toEqual(["my-main", "my-main"]);
  });
  it("there is a pause between two tries on the same model (and no pause before the first)", async () => {
    aiTiming.waitMs = 60; const t = Date.now(); const x = fake({ "gemini-3.5-flash": [busy, answer] });
    await generateVariants("story", [item], x.f); expect(Date.now() - t).toBeGreaterThanOrEqual(55);
    const t2 = Date.now(); await generateVariants("story", [item], fake({}).f); expect(Date.now() - t2).toBeLessThan(40);
  });
  it("the scanned page reader uses the same fallback and logs the model", async () => {
    const words = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ kind: "WORD_LIST", words: ["arrive", "boat", "harbor", "castle", "quiet", "river"].map((w) => ({ word: w, phonetic: "[x]", pos: "n." })) }) }] } }] }), { status: 200 });
    const x = fake({ "gemini-3.5-flash": [busy], "gemini-3.5-flash-lite": [words] }); const r = await ocrWordList(pics, x.f);
    expect(r.ok).toBe(true); expect(x.calls).toEqual(["gemini-3.5-flash", "gemini-3.5-flash", "gemini-3.5-flash-lite"]);
    expect(info.join("\n")).toContain("[gemini-ocr] part=words page=1 kind=WORD_LIST words=6 model=gemini-3.5-flash-lite");
  });
  it("no key appears in any log line of the fallback path", async () => {
    await generateVariants("story", [item], fake({ "gemini-3.5-flash": [busy], "gemini-3.5-flash-lite": [busy] }).f);
    expect(logged.join("\n") + info.join("\n")).not.toContain(KEY);
  });
});

describe("a Gemini error reaches the log and the admin", () => {
  it("a wrong key: logged with status and Gemini's text, no retry, no key anywhere", async () => {
    const f = vi.fn(async () => err(400, "INVALID_ARGUMENT", `API key not valid. Please pass a valid API key. (${KEY})`));
    const r = await ocrWordList(pics, f as unknown as typeof fetch);
    expect(r).toMatchObject({ ok: false, code: "http", kind: "badKey" });
    expect(f).toHaveBeenCalledTimes(1); // a wrong key would fail the same way on every model
    const line = logged.join("\n");
    expect(line).toContain("HTTP 400 INVALID_ARGUMENT"); expect(line).toContain("API key not valid"); expect(line).toContain("model=gemini-3.5-flash");
    expect(line).not.toContain(KEY); expect(JSON.stringify(r)).not.toContain(KEY);
    expect(!r.ok && r.message).toContain("Gemini HTTP 400 INVALID_ARGUMENT: API key not valid");
  });
  it("model not found, request too large and a refused request format each get their own reason", async () => {
    const run = (res: () => Response) => ocrWordList(pics, (async () => res()) as unknown as typeof fetch);
    expect(await run(() => err(404, "NOT_FOUND", "models/nope is not found"))).toMatchObject({ ok: false, kind: "modelNotFound" });
    expect(await run(() => err(413, "", "Request payload size exceeds the limit"))).toMatchObject({ ok: false, kind: "tooLarge" });
    expect(await run(() => err(400, "INVALID_ARGUMENT", "Invalid JSON payload received."))).toMatchObject({ ok: false, kind: "badRequest" });
    expect(await run(() => err(429, "RESOURCE_EXHAUSTED", "Quota exceeded"))).toMatchObject({ ok: false, code: "quota" });
  });
  it("a hiccup (HTTP 503) is tried twice on each of the two models, four requests in all", async () => {
    const f = vi.fn(async () => err(503, "UNAVAILABLE", "The model is overloaded"));
    expect(await ocrWordList(pics, f as unknown as typeof fetch)).toMatchObject({ ok: false, kind: "server" });
    expect(f).toHaveBeenCalledTimes(4);
  });
  it("an answer that is not JSON at all (a proxy page) is logged as text", async () => {
    const r = await ocrWordList(pics, (async () => new Response("<html>Bad gateway</html>", { status: 502 })) as unknown as typeof fetch);
    expect(r).toMatchObject({ ok: false, kind: "server" }); expect(logged.join("\n")).toContain("HTTP 502");
  });
  it("a network failure is logged and reported as such", async () => {
    const r = await ocrWordList(pics, (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch);
    expect(r).toMatchObject({ ok: false, kind: "network" }); expect(logged.join("\n")).toContain("fetch failed");
  });
  it("the variants call reports the same way", async () => {
    const r = await generateVariants("story", [{ index: 0, sentence: "Tom arrived.", words: ["arrive"] }], (async () => err(404, "NOT_FOUND", "models/nope is not found")) as unknown as typeof fetch);
    expect(r).toMatchObject({ ok: false, code: "http", kind: "modelNotFound" });
  });
});
