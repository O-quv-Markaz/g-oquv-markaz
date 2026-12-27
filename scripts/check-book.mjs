#!/usr/bin/env node
/**
 * Checks ONE book PDF on YOUR computer. Nothing is uploaded, nothing is written, the book text is never printed in full:
 * only counts and the word list of one unit.
 *
 *   node --no-warnings --experimental-strip-types scripts/check-book.mjs "path/to/book.pdf" [--unit 1] [--debug]
 *
 * Needs Node 22.6+ (the same project install as always: `pnpm install` once; no extra packages).
 * --debug additionally prints the first 80 characters of each page of the unit (to tune the parser); leave it off to keep text out.
 */
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--unit");
const unitArg = args.indexOf("--unit") >= 0 ? Number(args[args.indexOf("--unit") + 1]) : 1;
const debug = args.includes("--debug");
const die = (m) => { console.error(`\nXATO: ${m}\n`); process.exit(1); };

if (!file) die('kitob yo\'li berilmadi.\nIshlatish:  node --no-warnings --experimental-strip-types scripts/check-book.mjs "kitob.pdf"');
if (!Number.isInteger(unitArg) || unitArg < 1) die("--unit raqami noto'g'ri (masalan: --unit 1)");
if (!fs.existsSync(file)) die(`fayl topilmadi: ${file}\nYo'lni tirnoq ichida yozing va fayl kengaytmasi (.pdf) bilan.`);
if (!fs.statSync(file).isFile()) die(`bu fayl emas, papka: ${file}`);

let core, text, pdfjs;
try { core = await import("../src/lib/picture-core.ts"); text = await import("../src/lib/picture-pdf-text.ts"); }
catch (e) {
  die(`parser yuklanmadi (${e.code ?? e.message}).\nNode versiyangiz: ${process.version}. Node 22.6 yoki yangisi kerak va buyruq aynan shunday bo'lsin:\n  node --no-warnings --experimental-strip-types scripts/check-book.mjs "${file}"\n"zod" topilmasa: loyiha papkasida bir marta  pnpm install  ishlating.`);
}
try { pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs"); }
catch { die('pdfjs-dist topilmadi. Loyiha papkasida bir marta  pnpm install  ishlating (skriptni ham loyiha ichidan ishga tushiring).'); }

const bytes = new Uint8Array(fs.readFileSync(file));
if (Buffer.from(bytes.subarray(0, 5)).toString("latin1") !== "%PDF-") die("bu PDF fayl emas (boshlanishi %PDF- emas). Fayl buzilgan yoki boshqa formatda.");

let doc;
try { doc = await pdfjs.getDocument({ data: bytes, useSystemFonts: false, disableFontFace: true, verbosity: 0 }).promise; }
catch (e) { die(`PDF ochilmadi: ${e.message}. Parol bilan himoyalangan yoki buzilgan bo'lishi mumkin.`); }

const pages = await text.pagesOf(doc);
const chars = pages.reduce((n, p) => n + p.replace(/\s+/g, "").length, 0);
const ok = (v) => (v ? "HA" : "YO'Q");
const line = (s = "") => console.log(s);

line(`Fayl: ${path.basename(file)}`);
line("\n1. Matn qatlami");
line(`   sahifalar: ${pages.length}`);
line(`   harflar (bo'sh joysiz): ${chars}, sahifaga o'rtacha ${pages.length ? Math.round(chars / pages.length) : 0}`);
if (core.looksScanned(pages)) {
  line("   matn qatlami: YO'Q -> bu skaner qilingan PDF (rasm). Parser rasmdan o'qiy olmaydi.");
  die("PDF da matn qatlami yo'q (skaner). Matnli (qidiriladigan) PDF kerak yoki OCR qilingan nusxa.");
}
line("   matn qatlami: HA");

line("\n2. Qaysi kitob");
const head = pages.slice(0, 6).join("\n");
const m = /(?:essential\s+english\s+words|book)\s*[:\-]?\s*([1-6])\b/i.exec(head);
const fromName = /(?:^|[_\s-])([1-6])(?=\D*\.pdf$)/i.exec(path.basename(file));
line(`   birinchi sahifalardan: ${m ? `Book ${m[1]}  ("${m[0].replace(/\s+/g, " ").slice(0, 60)}")` : "aniqlanmadi"}`);
line(`   fayl nomidan: ${fromName ? `${fromName[1]}-raqam` : "aniqlanmadi"}`);

const book = core.parseBook(pages);
line("\n3. Unitlar");
line(`   topilgan unitlar: ${book.units.length}`);
if (book.units.length) line(`   raqamlar: ${book.units.map((u) => u.unit).join(", ")}`);
const bad = book.units.filter((u) => u.warnings.length);
if (bad.length) line(`   ogohlantirishli unitlar: ${bad.map((u) => `${u.unit} (${u.warnings.join("/")})`).join(", ")}`);
for (const w of book.warnings) line(`   ogohlantirish: ${w}`);
if (!book.units.length) {
  line("   Hech qanday 'Unit N' sarlavhasi topilmadi.");
  const hints = pages.map((p, i) => [i + 1, (p.match(/unit/gi) ?? []).length]).filter(([, n]) => n).slice(0, 8);
  line(`   'unit' so'zi uchragan sahifalar (sahifa:soni): ${hints.map(([a, b]) => `${a}:${b}`).join(" ") || "yo'q"}`);
  die("unit sarlavhalari tanilmadi. --debug bilan qayta ishga tushiring va natijani yuboring.");
}

const u = book.units.find((x) => x.unit === unitArg);
if (!u) die(`${unitArg}-unit topilmadi. Topilganlar: ${book.units.map((x) => x.unit).join(", ")}`);

line(`\n4. ${u.unit}-unit WORD LIST`);
line(`   so'zlar soni: ${u.words.length}`);
if (u.words.length) for (const w of u.words) line(`   - ${w.word}${w.phonetic ? `  [${w.phonetic}]` : ""}${w.pos ? `  ${w.pos}` : ""}`);
else line("   WORD LIST ichidan so'z ajratilmadi (format tanilmadi).");

const sentences = core.splitSentences(u.storyText);
line(`\n5. ${u.unit}-unit hikoyasi`);
line(`   hikoya topildi: ${ok(u.storyText.trim().length > 0)}  (${u.storyText.length} belgi)`);
line(`   gaplar soni: ${sentences.length}`);

const sel = core.selectSentences(u.storyText, u.words);
line("\n6. Yangi so'zli gaplar");
line(`   olingan gaplar: ${sel.sentences.length} / ${sel.totalSentences}`);
line(`   hikoyada topilgan so'zlar: ${sel.foundWords.length} / ${sel.wordCount}`);
line(`   topilmagan so'zlar (${sel.missingWords.length}): ${sel.missingWords.join(", ") || "yo'q"}`);
if (u.warnings.length) line(`\nOgohlantirishlar: ${u.warnings.join(", ")}  (noWordList = WORD LIST topilmadi, noStory = hikoya topilmadi, noWords = so'z ajratilmadi)`);

if (debug) {
  line("\n--debug: unit sahifalarining boshi (80 belgi)");
  let n = 0;
  pages.forEach((p, i) => { if (new RegExp(`^\\s*unit\\s+${u.unit}\\b`, "im").test(p)) { n++; line(`   p${i + 1}: ${p.replace(/\s+/g, " ").slice(0, 80)}`); } });
  if (!n) line("   (unit sarlavhasi bor sahifa topilmadi)");
}
line("");
