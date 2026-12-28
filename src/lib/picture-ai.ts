import "server-only";
import { checkVariants, extractJson, type VariantItem, type WordEntry } from "./picture-core";
import { checkOcrStory, checkOcrWords, type OcrCheck, type OcrSentence } from "./picture-ocr";

/**
 * The two outside services of the picture story. Keys are read from the server environment only and never leave this file
 * (nothing here is imported by client code, and no key is put in a URL, a log line or an error text).
 *   Gemini                  GEMINI_API_KEY (+ optional GEMINI_MODEL)         the variants of every sentence, as strict JSON
 *   Cloudflare Workers AI   CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_AI_TOKEN      the pictures (flux-1-schnell)
 */
type Fetch = typeof fetch;
/** Only a hiccup is tried again; a wrong key, a missing model, a too big or malformed request would fail the same way every time. */
const RETRY = new Set<GeminiKind>(["server", "network", "empty"]);
export const MAX_RETRIES = 2; // after the first answer: at most two more tries, then the admin sees the error
/** The Gemini model used for the variants and for reading scanned pages (vision). `GEMINI_MODEL` overrides it. gemini-2.5-flash accepts images. */
export const GEMINI_DEFAULT_MODEL = "gemini-2.5-flash";
export const geminiModel = () => process.env.GEMINI_MODEL || GEMINI_DEFAULT_MODEL;
export const IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";

export const aiConfigured = () => ({ gemini: !!process.env.GEMINI_API_KEY, images: !!process.env.CLOUDFLARE_ACCOUNT_ID && !!process.env.CLOUDFLARE_AI_TOKEN });

export interface AskItem { index: number; sentence: string; words: string[] }
export type VariantsResult =
  | { ok: true; character: string; items: Map<number, VariantItem> }
  | { ok: false; code: "noKey" | "quota" | "invalid" | "http"; message: string; kind?: GeminiKind };

function instructions(story: string, items: AskItem[], fix?: Map<number, string>): string {
  const list = items.map((i) => `${i.index}. "${i.sentence}"  [new words: ${i.words.join(", ")}]`).join("\n");
  return [
    "You make picture-matching exercises for English learners from a story.",
    "Reply with ONE JSON object and nothing else:",
    '{"character": string, "items": [{"index": number, "question": string, "scenePrompt": string, "options": [{"kind": "CORRECT"|"PLACE"|"TIME"|"PERSON"|"ACTION", "text": string, "imagePrompt": string, "note": string}]}]}',
    "Rules:",
    '- "character": ONE short English description of the main character as he/she/it looks in EVERY picture (age, hair, clothes, colours). One for the whole story.',
    '- one entry in "items" for every sentence below, with the same "index".',
    '- "question": a short English question that asks which picture matches the sentence.',
    '- "scenePrompt": English, describes the scene of the sentence as one big illustration that SHOWS the sentence (what the student studies before the question). It must be a different picture from every option image: another viewpoint or moment, same story event.',
    '- exactly 4 "options" per item: ONE with kind "CORRECT" that shows exactly what the sentence says; THREE wrong ones, each with a different kind chosen from PLACE, TIME, PERSON, ACTION: the picture is the same scene but differs ONLY in that one thing (other place / other time of day or season / other person / other action).',
    '- "text": one short English sentence saying what that picture shows. "note": at most 12 words saying how a wrong picture differs from the sentence (empty for CORRECT).',
    '- "imagePrompt": English, describes ONLY the scene (no style words, no text in the picture, do not repeat the character description).',
    '- never use the same text, or the same imagePrompt or scenePrompt, twice in one item.',
    fix && fix.size ? `Fix these problems from your last answer (send only these items again):\n${[...fix].map(([i, m]) => `${i}: ${m}`).join("\n")}` : "",
    "",
    `Story (for context):\n${story.slice(0, 6000)}`,
    "",
    `Sentences:\n${list}`,
  ].filter(Boolean).join("\n");
}

type Part = { text: string } | { inline_data: { mime_type: string; data: string } };
/** The instructions, then every page picture labelled "Picture n" (n counts from 1 in the order sent). */
function partsOf(prompt: string, images: Buffer[]): Part[] {
  const parts: Part[] = [{ text: prompt }];
  images.forEach((img, i) => { parts.push({ text: `Picture ${i + 1}:` }, { inline_data: { mime_type: "image/jpeg", data: img.toString("base64") } }); });
  return parts;
}
export type GeminiKind = "badKey" | "modelNotFound" | "quota" | "tooLarge" | "badRequest" | "server" | "network" | "empty";
/** What a Gemini HTTP error means for the admin. Only `server`, `network` and `empty` are worth trying again. */
export function classifyGemini(status: number, apiStatus: string, message: string): GeminiKind {
  const m = `${apiStatus} ${message}`;
  if (status === 429 || /RESOURCE_EXHAUSTED/i.test(m)) return "quota";
  if (status === 401 || status === 403 || /API_KEY_INVALID|api key (not valid|expired|not found)|PERMISSION_DENIED|UNAUTHENTICATED/i.test(m)) return "badKey";
  if (status === 404 || /models\/\S+ is not found|not supported for generateContent|NOT_FOUND/i.test(m)) return "modelNotFound";
  if (status === 413 || /too large|exceeds the maximum|payload size|request size|request payload/i.test(m)) return "tooLarge";
  if (status >= 500) return "server";
  return "badRequest";
}
/** The error text of Gemini is not a secret, but a key must never reach a log or a screen: any key-looking text is blanked. */
export function cleanGeminiText(text: string): string {
  let t = text;
  const key = process.env.GEMINI_API_KEY;
  if (key && key.length >= 8) t = t.split(key).join("[key]");
  return t.replace(/AIza[0-9A-Za-z_-]{20,}/g, "[key]").replace(/\s+/g, " ").trim().slice(0, 400);
}

type GeminiFail = { ok: false; code: "quota" | "http"; kind: GeminiKind; message: string };
async function gemini(prompt: string, fetchImpl: Fetch, images: Buffer[] = [], temperature = 0.6, what = "text"): Promise<{ ok: true; text: string } | GeminiFail> {
  const model = geminiModel();
  const fail = (kind: GeminiKind, message: string): GeminiFail => ({ ok: false, code: kind === "quota" ? "quota" : "http", kind, message });
  let res: Response;
  try {
    res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY ?? "" },
      body: JSON.stringify({ contents: [{ role: "user", parts: partsOf(prompt, images) }], generationConfig: { responseMimeType: "application/json", temperature } }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (e) {
    const msg = cleanGeminiText(e instanceof Error ? `${e.name}: ${e.message}` : "network");
    console.error(`[gemini] ${what} model=${model} no answer: ${msg}`);
    return fail("network", `network: ${msg}`);
  }
  if (!res.ok) {
    // Gemini answers {"error": {"code", "message", "status"}}: log it (never the key) and hand the same text to the admin
    let apiStatus = "", apiMessage = "";
    const raw = await res.text().catch(() => "");
    try { const j = JSON.parse(raw) as { error?: { message?: string; status?: string } }; apiStatus = j.error?.status ?? ""; apiMessage = j.error?.message ?? ""; } catch { apiMessage = raw; }
    const message = cleanGeminiText(apiMessage) || "(no error text)";
    const kind = classifyGemini(res.status, apiStatus, message);
    console.error(`[gemini] ${what} model=${model} HTTP ${res.status}${apiStatus ? ` ${apiStatus}` : ""}: ${message}${images.length ? ` (pictures: ${images.length}, ${Math.round(images.reduce((a, b) => a + b.length, 0) / 1024)} KB)` : ""}`);
    return fail(kind, `Gemini HTTP ${res.status}${apiStatus ? ` ${apiStatus}` : ""}: ${message}`);
  }
  try {
    const j = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[]; promptFeedback?: { blockReason?: string } };
    const t = j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    if (t) return { ok: true, text: t };
    const why = j.promptFeedback?.blockReason ?? j.candidates?.[0]?.finishReason ?? "empty reply";
    console.error(`[gemini] ${what} model=${model} HTTP 200 but no text: ${why}`);
    return fail("empty", `Gemini returned no text (${why})`);
  } catch { return fail("empty", "Gemini reply was not JSON"); }
}

/** Asks Gemini for the variants of all sentences; a broken or incomplete answer is asked for again (only the broken items), twice at most. */
export async function generateVariants(story: string, items: AskItem[], fetchImpl: Fetch = fetch): Promise<VariantsResult> {
  if (!process.env.GEMINI_API_KEY) return { ok: false, code: "noKey", message: "GEMINI_API_KEY is not set" };
  const good = new Map<number, VariantItem>();
  let character = "";
  let todo = items.map((i) => i.index);
  let fix: Map<number, string> | undefined;
  let last = "no answer";
  for (let attempt = 0; attempt <= MAX_RETRIES && todo.length > 0; attempt++) {
    const r = await gemini(instructions(story, items.filter((i) => todo.includes(i.index)), fix), fetchImpl, [], 0.6, "variants");
    if (!r.ok) { if (r.code === "quota" || !RETRY.has(r.kind)) return { ok: false, code: r.code, message: r.message, kind: r.kind }; last = r.message; continue; }
    let raw: unknown;
    try { raw = extractJson(r.text); } catch { last = "the reply is not JSON"; fix = new Map(todo.map((i) => [i, "the reply was not valid JSON"])); continue; }
    const c = checkVariants(raw, todo);
    if (c.fatal) { last = c.fatal; fix = new Map(todo.map((i) => [i, c.fatal!])); continue; }
    if (!character && c.character) character = c.character;
    for (const [k, v] of c.good) good.set(k, v);
    todo = todo.filter((i) => !good.has(i));
    fix = c.problems;
    last = [...c.problems].map(([i, m]) => `#${i}: ${m}`).join("; ") || last;
  }
  if (todo.length > 0 || !character) return { ok: false, code: "invalid", message: `Gemini did not return a valid answer after ${MAX_RETRIES + 1} tries (${last.slice(0, 300)})` };
  return { ok: true, character, items: good };
}

export type ImageResult = { ok: true; image: Buffer } | { ok: false; code: "noKey" | "quota" | "failed"; message: string };

/** One picture from Cloudflare Workers AI. `quota` means the daily free allowance is used up: stop and continue another day. */
export async function generateImage(prompt: string, fetchImpl: Fetch = fetch): Promise<ImageResult> {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID, token = process.env.CLOUDFLARE_AI_TOKEN;
  if (!account || !token) return { ok: false, code: "noKey", message: "CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_AI_TOKEN are not set" };
  let res: Response;
  try {
    res = await fetchImpl(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/run/${IMAGE_MODEL}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ prompt: prompt.slice(0, 2000), steps: 4 }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch { return { ok: false, code: "failed", message: "network" }; }
  let j: { success?: boolean; result?: { image?: string }; errors?: { code?: number; message?: string }[] } = {};
  try { j = await res.json(); } catch { /* not JSON: handled below */ }
  const errs = j.errors ?? [];
  if (res.status === 429 || errs.some((e) => e.code === 4006 || /daily free allocation|neurons|rate limit/i.test(e.message ?? ""))) return { ok: false, code: "quota", message: "Cloudflare quota" };
  const b64 = j.result?.image;
  if (!res.ok || !j.success || !b64) return { ok: false, code: "failed", message: (errs[0]?.message ?? `HTTP ${res.status}`).slice(0, 200) };
  const image = Buffer.from(b64, "base64");
  return image.length > 100 ? { ok: true, image } : { ok: false, code: "failed", message: "empty picture" };
}


// ================================================================ scanned books: Gemini vision reads the page pictures
export type OcrResult<T> =
  | { ok: true; value: T; skipped: number[] }
  | { ok: false; code: "noKey" | "quota" | "wrongPages" | "invalid" | "http"; message: string; pages?: number[]; kind?: GeminiKind };

const KINDS = 'classify EVERY picture: "WORD_LIST" (the list of new words of a unit), "STORY" (the reading text of a unit), "EXERCISE" (questions, tests, tasks) or "OTHER" (cover, contents, pictures only, blank)';
function wordsInstructions(count: number, fix?: string): string {
  return [
    `You read ${count} scanned page picture${count > 1 ? "s" : ""} of an English vocabulary book (4000 Essential English Words). Reply with ONE JSON object and nothing else:`,
    '{"pages": [{"page": number, "kind": "WORD_LIST"|"STORY"|"EXERCISE"|"OTHER"}], "words": [{"page": number, "word": string, "phonetic": string, "pos": string}]}',
    "Rules:",
    `- "pages": ${KINDS}. One entry per picture, "page" is the picture number (1 to ${count}).`,
    '- "words": ONLY from pictures you classed as WORD_LIST. Every numbered headword of the list, in reading order, with "page" = the picture it is on.',
    '- "word": the headword exactly as printed (letters only, no number). "phonetic": the transcription as printed (for example "/əˈraɪv/"), empty if there is none. "pos": the part of speech as printed (for example "v.", "n.", "adj."), empty if there is none.',
    "- do NOT put words of a story, an exercise or a test into the list. Do not invent words. Do not translate.",
    fix ? `Your last answer was refused: ${fix}. Answer again.` : "",
  ].filter(Boolean).join("\n");
}
function storyInstructions(count: number, fix?: string): string {
  return [
    `You read ${count} scanned page picture${count > 1 ? "s" : ""} of an English vocabulary book (4000 Essential English Words). Reply with ONE JSON object and nothing else:`,
    '{"pages": [{"page": number, "kind": "WORD_LIST"|"STORY"|"EXERCISE"|"OTHER"}], "sentences": [{"page": number, "text": string, "bold": [string]}]}',
    "Rules:",
    `- "pages": ${KINDS}. One entry per picture, "page" is the picture number (1 to ${count}).`,
    '- "sentences": ONLY from pictures you classed as STORY. Every sentence of the story text, in reading order, one entry per sentence, with "page" = the picture where the sentence STARTS. A sentence that continues on the next picture is joined into one entry. Do not include headings, page numbers, word lists, questions or tests.',
    '- "text": the sentence exactly as printed (fix only line breaks and hyphenation at line ends). "bold": the words of THIS sentence that are printed in red or in bold type (new words of the unit), written as they stand in the sentence; empty list if none.',
    "- do NOT put words from a WORD LIST, an exercise or a test into the sentences. Do not invent or translate anything.",
    fix ? `Your last answer was refused: ${fix}. Answer again.` : "",
  ].filter(Boolean).join("\n");
}

/**
 * Reads the pictures of ONE part of a unit (the WORD LIST pages, or the story pages) with Gemini vision.
 * The pictures live in memory only: they are not stored anywhere. A broken or refused answer is asked for again, twice at most.
 */
async function ocrPart<T>(images: Buffer[], fetchImpl: Fetch, instr: (n: number, fix?: string) => string, check: (raw: unknown, n: number) => OcrCheck<T>): Promise<OcrResult<T>> {
  if (!process.env.GEMINI_API_KEY) return { ok: false, code: "noKey", message: "GEMINI_API_KEY is not set" };
  let fix: string | undefined, last = "no answer", lastPages: number[] | undefined, lastCode: "invalid" | "wrongPages" | "http" = "invalid", kindOf: GeminiKind | undefined;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const r = await gemini(instr(images.length, fix), fetchImpl, images, 0, "ocr");
    if (!r.ok) { if (r.code === "quota" || !RETRY.has(r.kind)) return { ok: false, code: r.code, message: r.message, kind: r.kind }; last = r.message; lastCode = "http"; kindOf = r.kind; continue; }
    let raw: unknown;
    try { raw = extractJson(r.text); } catch { fix = "the reply was not valid JSON"; last = fix; lastCode = "invalid"; continue; }
    const c = check(raw, images.length);
    if (c.ok) return { ok: true, value: c.value, skipped: c.skipped };
    fix = c.message; last = c.message; lastCode = c.code; lastPages = c.pages;
  }
  return { ok: false, code: lastCode, message: `Gemini did not return a valid answer after ${MAX_RETRIES + 1} tries (${last.slice(0, 300)})`, pages: lastPages, kind: kindOf };
}
export const ocrWordList = (images: Buffer[], fetchImpl: Fetch = fetch): Promise<OcrResult<WordEntry[]>> => ocrPart(images, fetchImpl, wordsInstructions, checkOcrWords);
export const ocrStory = (images: Buffer[], fetchImpl: Fetch = fetch): Promise<OcrResult<OcrSentence[]>> => ocrPart(images, fetchImpl, storyInstructions, checkOcrStory);
