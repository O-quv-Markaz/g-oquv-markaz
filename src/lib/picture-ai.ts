import "server-only";
import { checkVariants, extractJson, type VariantItem, type WordEntry } from "./picture-core";
import { OCR_MIN_WORDS, OCR_MIN_WORDS_PER_PAGE, checkOcrStoryPage, checkOcrWordsPage, joinStoryPages, type OcrSentence, type PageKind, type PageRead } from "./picture-ocr";

/**
 * The two outside services of the picture story. Keys are read from the server environment only and never leave this file
 * (nothing here is imported by client code, and no key is put in a URL, a log line or an error text).
 *   Gemini                  GEMINI_API_KEY (+ optional GEMINI_MODEL, GEMINI_FALLBACK_MODEL)   the variants of every sentence, as strict JSON
 *   Cloudflare Workers AI   CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_AI_TOKEN      the pictures (flux-1-schnell)
 */
type Fetch = typeof fetch;
/** A hiccup is tried again (and then on the other model): overload / server error, a used-up quota, no answer, an empty answer.
 *  A wrong key, a too big or a malformed request would fail the same way on every model, so those stop at once. */
const TRANSIENT = new Set<GeminiKind>(["server", "network", "empty", "quota"]);
export const MAX_RETRIES = 2; // a broken (not JSON / incomplete) answer is asked for again: at most two more times
/** The Gemini model used for the variants and for reading scanned pages (vision). `GEMINI_MODEL` overrides it. */
export const GEMINI_DEFAULT_MODEL = "gemini-3.5-flash";
/** Used when the main model is overloaded (503) or its quota is used up (429). `GEMINI_FALLBACK_MODEL` overrides it. */
export const GEMINI_FALLBACK_DEFAULT_MODEL = "gemini-3.5-flash-lite";
export const geminiModel = () => process.env.GEMINI_MODEL?.trim() || GEMINI_DEFAULT_MODEL;
export const geminiFallbackModel = () => process.env.GEMINI_FALLBACK_MODEL?.trim() || GEMINI_FALLBACK_DEFAULT_MODEL;
/** At most 2 tries on each model, so one question costs at most 4 requests in total (the quota is not burnt on a model that keeps saying no). */
export const TRIES_PER_MODEL = 2;
/** The pause between two tries on the same model (a quota answer waits twice as long). The tests set it to 0. */
export const aiTiming = { waitMs: 2000 };
export const IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";

export const aiConfigured = () => ({ gemini: !!process.env.GEMINI_API_KEY, images: !!process.env.CLOUDFLARE_ACCOUNT_ID && !!process.env.CLOUDFLARE_AI_TOKEN });

export interface AskItem { index: number; sentence: string; words: string[] }
export type VariantsResult =
  | { ok: true; character: string; items: Map<number, VariantItem>; /** the model that answered (the last one, if more than one did) and whether any answer came from the fallback model */ model: string; fallback: boolean }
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

type GeminiFail = { ok: false; code: "quota" | "http"; kind: GeminiKind; message: string; /** a daily quota: waiting for a minute does not help, so the same model is not asked again */ daily?: boolean };
type GeminiGood = { ok: true; text: string; model: string; fallback: boolean; calls: number };
const sleep = (ms: number) => (ms > 0 ? new Promise<void>((r) => setTimeout(r, ms)) : Promise.resolve());

/**
 * One question to Gemini with the main model; when it is busy (503 / 5xx), its quota is used up (429) or it has no answer, the fallback model is asked.
 * At most TRIES_PER_MODEL tries on each model, with a pause between two tries. Which model answered is logged and returned.
 */
async function gemini(prompt: string, fetchImpl: Fetch, images: Buffer[] = [], temperature = 0.6, what = "text"): Promise<GeminiGood | (GeminiFail & { calls: number })> {
  const models = [geminiModel()];
  const fb = geminiFallbackModel();
  if (fb !== models[0]) models.push(fb);
  let calls = 0, last: GeminiFail | null = null;
  for (let m = 0; m < models.length; m++) {
    const model = models[m]!;
    for (let attempt = 1; attempt <= TRIES_PER_MODEL; attempt++) {
      if (attempt > 1) await sleep(aiTiming.waitMs * (last?.kind === "quota" ? 2 : 1));
      calls++;
      const r = await geminiOnce(model, prompt, fetchImpl, images, temperature, what);
      if (r.ok) {
        console.info(`[gemini] ${what} answered by model=${model}${m > 0 ? " (fallback)" : ""}${calls > 1 ? ` after ${calls} requests` : ""}`);
        return { ok: true, text: r.text, model, fallback: m > 0, calls };
      }
      last = r;
      if (!TRANSIENT.has(r.kind) && r.kind !== "modelNotFound") return { ...r, calls }; // the same on every model: stop here
      if (r.kind === "modelNotFound" || r.daily) break; // this model cannot be used now: no second try on it
    }
    if (m < models.length - 1) console.warn(`[gemini] ${what} model=${model} did not answer (${last?.kind}); trying the fallback model=${models[m + 1]}`);
  }
  console.error(`[gemini] ${what} failed on ${models.join(" and ")} after ${calls} requests (${last?.kind})`);
  return { ...last!, calls };
}

async function geminiOnce(model: string, prompt: string, fetchImpl: Fetch, images: Buffer[], temperature: number, what: string): Promise<{ ok: true; text: string } | GeminiFail> {
  const fail = (kind: GeminiKind, message: string, daily?: boolean): GeminiFail => ({ ok: false, code: kind === "quota" ? "quota" : "http", kind, message, ...(daily && { daily }) });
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
    return fail(kind, `Gemini HTTP ${res.status}${apiStatus ? ` ${apiStatus}` : ""}: ${message}`, kind === "quota" && /PerDay|per day|daily/i.test(raw));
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
  let last = "no answer", model = geminiModel(), usedFallback = false;
  for (let attempt = 0; attempt <= MAX_RETRIES && todo.length > 0; attempt++) {
    const r = await gemini(instructions(story, items.filter((i) => todo.includes(i.index)), fix), fetchImpl, [], 0.6, "variants");
    if (!r.ok) return { ok: false, code: r.code, message: r.message, kind: r.kind }; // both models were tried already
    model = r.model; usedFallback ||= r.fallback;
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
  return { ok: true, character, items: good, model, fallback: usedFallback };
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
export interface PageWarning { page: number; kind: string; expected: string }
export type OcrResult<T> =
  | { ok: true; value: T; warnings: PageWarning[] }
  | { ok: false; code: "noKey" | "quota" | "empty" | "invalid" | "http"; message: string; kind?: GeminiKind };

const WORDS_RULES = [
  "This is ONE scanned page from the WORD LIST of a unit of the vocabulary book 4000 Essential English Words.",
  "On a WORD LIST page every new word (headword) is printed in BOLD. Beside each headword there is its phonetic transcription (for example /əˈraɪv/), usually its part of speech, a short definition and an example sentence.",
  "Read the page and return EVERY bold headword, in reading order, from the top of the page to the bottom (a page normally has about 10 to 20 of them; look at every column and every block).",
  "Take ONLY the bold headword itself. Never take a word from a definition or from an example sentence. Do not invent words. Do not translate.",
];
const STORY_RULES = [
  "This is ONE scanned page of the reading story of a unit of the vocabulary book 4000 Essential English Words.",
  "On a story page there is a title and then the story text. The new words of the unit are printed in BOLD (or in red) inside the text.",
  "Read the text of the story and return EVERY sentence, in reading order, one entry per sentence. Skip the title, page numbers and any question, exercise or word list.",
  "A sentence that starts on the previous page or goes on to the next page is returned as printed on this page (the pieces are joined later).",
  "For every sentence give the words of THAT sentence that are printed in bold or red in \"bold\" (written as they stand in the sentence), or an empty list.",
  "Do not invent anything. Do not translate. Do not put the title in a sentence.",
];
const KIND_RULE = '"kind": what you think this page is: "WORD_LIST", "STORY", "EXERCISE" (questions, tests, tasks) or "OTHER". This is only information: the teacher already knows which part this page belongs to, so ALWAYS read it as asked, whatever you think it is.';

function wordsInstructions(fix?: string, hint?: string): string {
  return [...WORDS_RULES, "Reply with ONE JSON object and nothing else:", '{"kind": "WORD_LIST", "words": [{"word": string, "phonetic": string, "pos": string}]}',
    KIND_RULE, '"word": the headword as printed, letters only, no number. "phonetic": the transcription as printed, empty if there is none. "pos": the part of speech as printed (for example "v.", "n.", "adj."), empty if there is none.',
    hint ?? "", fix ? `Your last answer was refused: ${fix}. Answer again.` : ""].filter(Boolean).join("\n");
}
function storyInstructions(fix?: string, hint?: string): string {
  return [...STORY_RULES, "Reply with ONE JSON object and nothing else:", '{"kind": "STORY", "sentences": [{"text": string, "bold": [string]}]}',
    KIND_RULE, '"text": the sentence exactly as printed (fix only line breaks and hyphenation at line ends).',
    hint ?? "", fix ? `Your last answer was refused: ${fix}. Answer again.` : ""].filter(Boolean).join("\n");
}

type PageOk<T> = { ok: true; kind: PageKind; value: T[] };
/**
 * ONE page, ONE Gemini call (two pages are never mixed in a request). A broken answer is asked for again, twice at most.
 * The page is logged: its number, the kind Gemini gave and how many words/sentences came out.
 */
async function readPage<T>(part: "words" | "story", image: Buffer, page: number, fetchImpl: Fetch, instr: (fix?: string, hint?: string) => string, check: (raw: unknown) => PageRead<T>, hint?: string): Promise<PageOk<T> | Extract<OcrResult<never>, { ok: false }>> {
  let fix: string | undefined, last = "no answer", lastCode: "invalid" = "invalid";
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const r = await gemini(instr(fix, hint), fetchImpl, [image], 0, `ocr page ${page}`);
    if (!r.ok) return { ok: false, code: r.code, message: r.message, kind: r.kind }; // both models were tried already
    let raw: unknown;
    try { raw = extractJson(r.text); } catch { fix = "the reply was not valid JSON"; last = fix; lastCode = "invalid"; continue; }
    const c = check(raw);
    if (c.ok) { console.info(`[gemini-ocr] part=${part} page=${page} kind=${c.kind} ${part === "words" ? "words" : "sentences"}=${c.value.length} model=${r.model}${attempt ? ` (try ${attempt + 1})` : ""}`); return c; }
    fix = c.message; last = c.message; lastCode = "invalid";
  }
  console.error(`[gemini-ocr] part=${part} page=${page} FAILED after ${MAX_RETRIES + 1} tries: ${last}`);
  return { ok: false, code: lastCode, message: `Gemini did not return a valid answer for page ${page} after ${MAX_RETRIES + 1} tries (${last.slice(0, 300)})` };
}

/**
 * Reads the pages of ONE part (the admin says which part a page belongs to), page by page. The kind Gemini gives a page only makes a warning.
 * When the whole part gives too little (fewer than `min` items) the thin pages are read again, up to twice, and the best read of each page is kept.
 */
async function readPart<T>(part: "words" | "story", images: Buffer[], from: number, fetchImpl: Fetch, instr: (fix?: string, hint?: string) => string, check: (raw: unknown) => PageRead<T>, min: number, perPage: number): Promise<{ ok: true; pages: PageOk<T>[]; warnings: PageWarning[] } | Extract<OcrResult<never>, { ok: false }>> {
  if (!process.env.GEMINI_API_KEY) return { ok: false, code: "noKey", message: "GEMINI_API_KEY is not set" };
  const best: (PageOk<T> | null)[] = images.map(() => null);
  let todo = images.map((_, i) => i), hints = new Map<number, string>();
  for (let round = 0; round <= MAX_RETRIES; round++) {
    for (const i of todo) {
      const r = await readPage(part, images[i]!, from + i, fetchImpl, instr, check, hints.get(i));
      if (!r.ok) return r;
      if (!best[i] || r.value.length > best[i]!.value.length) best[i] = r;
    }
    const total = best.reduce((a, b) => a + (b?.value.length ?? 0), 0);
    if (total >= min) break;
    // too little came out: that is a bad read, not an empty page. Read the thin pages again, saying so.
    todo = images.map((_, i) => i).filter((i) => (best[i]?.value.length ?? 0) < perPage);
    if (todo.length === 0) todo = images.map((_, i) => i);
    hints = new Map(todo.map((i) => [i, `A previous read of this page found only ${best[i]?.value.length ?? 0} ${part === "words" ? "words" : "sentences"}, which is too few. Look at the whole page again, every block and column, and return everything.`]));
  }
  const total = best.reduce((a, b) => a + (b?.value.length ?? 0), 0);
  const pages = best.map((b) => b!);
  const expected = part === "words" ? "WORD_LIST" : "STORY";
  const warnings = pages.map((p, i) => ({ page: from + i, kind: p.kind, expected })).filter((w) => w.kind !== w.expected);
  if (total < min) {
    const detail = pages.map((p, i) => `page ${from + i}: kind=${p.kind}, ${p.value.length}`).join("; ");
    console.error(`[gemini-ocr] part=${part} only ${total} ${part === "words" ? "words" : "sentences"} (need ${min}) after ${MAX_RETRIES + 1} reads: ${detail}`);
    return { ok: false, code: "empty", message: `Only ${total} ${part === "words" ? "words" : "sentences"} could be read from the pages (at least ${min} needed). ${detail}` };
  }
  return { ok: true, pages, warnings };
}

export async function ocrWordList(images: Buffer[], fetchImpl: Fetch = fetch, from = 1): Promise<OcrResult<WordEntry[]>> {
  const r = await readPart("words", images, from, fetchImpl, wordsInstructions, checkOcrWordsPage, OCR_MIN_WORDS, OCR_MIN_WORDS_PER_PAGE);
  if (!r.ok) return r;
  const seen = new Set<string>(), words: WordEntry[] = [];
  for (const p of r.pages) for (const w of p.value) if (!seen.has(w.word.toLowerCase())) { seen.add(w.word.toLowerCase()); words.push(w); }
  return { ok: true, value: words, warnings: r.warnings };
}
export async function ocrStory(images: Buffer[], fetchImpl: Fetch = fetch, from = 1): Promise<OcrResult<OcrSentence[]>> {
  const r = await readPart("story", images, from, fetchImpl, storyInstructions, checkOcrStoryPage, 1, 1);
  if (!r.ok) return r;
  return { ok: true, value: joinStoryPages(r.pages.map((p) => p.value)), warnings: r.warnings };
}
