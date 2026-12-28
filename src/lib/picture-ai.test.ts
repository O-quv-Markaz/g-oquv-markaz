import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GEMINI_DEFAULT_MODEL, classifyGemini, cleanGeminiText, geminiModel, generateVariants, ocrWordList } from "./picture-ai";

const KEY = "AIzaSyTESTTESTTESTTESTTESTTESTTEST12";
const err = (status: number, apiStatus: string, message: string) => new Response(JSON.stringify({ error: { code: status, message, status: apiStatus } }), { status });
const pics = [Buffer.from("jpeg")];
let logged: string[] = [];

beforeEach(() => { process.env.GEMINI_API_KEY = KEY; delete process.env.GEMINI_MODEL; logged = []; vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => { logged.push(a.join(" ")); }); });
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

describe("the model that is used", () => {
  it("is gemini-2.5-flash (it reads pictures) unless GEMINI_MODEL says otherwise; the check script uses the same default", () => {
    expect(GEMINI_DEFAULT_MODEL).toBe("gemini-2.5-flash"); expect(geminiModel()).toBe("gemini-2.5-flash");
    process.env.GEMINI_MODEL = "gemini-2.0-flash"; expect(geminiModel()).toBe("gemini-2.0-flash");
    expect(fs.readFileSync(path.join(__dirname, "..", "..", "scripts", "check-gemini.mjs"), "utf8")).toContain(`const DEFAULT_MODEL = "${GEMINI_DEFAULT_MODEL}"`);
  });
});

describe("a Gemini error reaches the log and the admin", () => {
  it("a wrong key: logged with status and Gemini's text, no retry, no key anywhere", async () => {
    const f = vi.fn(async () => err(400, "INVALID_ARGUMENT", `API key not valid. Please pass a valid API key. (${KEY})`));
    const r = await ocrWordList(pics, f as unknown as typeof fetch);
    expect(r).toMatchObject({ ok: false, code: "http", kind: "badKey" });
    expect(f).toHaveBeenCalledTimes(1); // a wrong key would fail the same way again
    const line = logged.join("\n");
    expect(line).toContain("HTTP 400 INVALID_ARGUMENT"); expect(line).toContain("API key not valid"); expect(line).toContain("model=gemini-2.5-flash");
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
  it("a hiccup (HTTP 503) is tried again, three tries in all", async () => {
    const f = vi.fn(async () => err(503, "UNAVAILABLE", "The model is overloaded"));
    expect(await ocrWordList(pics, f as unknown as typeof fetch)).toMatchObject({ ok: false, kind: "server" });
    expect(f).toHaveBeenCalledTimes(3);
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
