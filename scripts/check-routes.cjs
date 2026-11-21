#!/usr/bin/env node
/**
 * Fails when two pages / route handlers in src/app resolve to the same URL (Next.js refuses to compile then:
 * "You cannot have two parallel pages that resolve to the same path"). Route groups "(x)" and parallel slots "@x" do not
 * appear in a URL, so  [locale]/(student)/dashboard/page.tsx  and  [locale]/dashboard/page.tsx  clash.
 * Also catches: a page and a route handler in one folder, different dynamic-segment names at the same position,
 * and (with --list) prints every page / route / layout with its final URL.
 * Cross-platform: only path.join / path.sep, no shell.
 */
const fs = require("node:fs");
const path = require("node:path");

const ENTRY = /^(page|route)\.(tsx|ts|jsx|js|mdx)$/;
const LAYOUT = /^layout\.(tsx|ts|jsx|js)$/;
const isGroup = (s) => /^\([^.)][^)]*\)$/.test(s); // "(student)" but not an intercepting "(.)photo"
const isSlot = (s) => s.startsWith("@");

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

function urlOf(appDir, file) {
  const segs = path.relative(appDir, path.dirname(file)).split(path.sep).filter(Boolean);
  return "/" + segs.filter((s) => !isGroup(s) && !isSlot(s)).join("/");
}

/** The normalised key used to compare: dynamic segment names are irrelevant to *which* URLs match. */
const shape = (url) => url.split("/").map((s) => (/^\[\[?\.\.\./.test(s) ? "[...]" : /^\[.+\]$/.test(s) ? "[]" : s)).join("/");

function analyse(appDir) {
  const files = walk(appDir);
  const entries = files.filter((f) => ENTRY.test(path.basename(f)));
  const layouts = files.filter((f) => LAYOUT.test(path.basename(f)));
  const rel = (f) => path.relative(path.dirname(appDir), f).split(path.sep).join("/");
  const problems = [];

  const byUrl = new Map();
  for (const f of entries) {
    const u = urlOf(appDir, f);
    byUrl.set(u, [...(byUrl.get(u) ?? []), f]);
  }
  for (const [u, fs_] of byUrl) if (fs_.length > 1) problems.push({ kind: "same-url", url: u, files: fs_.map(rel) });

  // same position, same shape, but spelled differently ([id] vs [slug]) -> Next: "different slug names for the same dynamic path"
  const byShape = new Map();
  for (const [u, fs_] of byUrl) byShape.set(shape(u), [...(byShape.get(shape(u)) ?? []), [u, fs_]]);
  for (const [, list] of byShape) if (list.length > 1) problems.push({ kind: "dynamic-name-clash", url: list.map(([u]) => u).join("  vs  "), files: list.flatMap(([, f]) => f.map(rel)) });

  for (const dir of new Set(entries.map((f) => path.dirname(f)))) {
    const names = fs.readdirSync(dir).filter((n) => ENTRY.test(n));
    if (names.length > 1) problems.push({ kind: "page-and-route", url: urlOf(appDir, path.join(dir, "x")), files: names.map((n) => rel(path.join(dir, n))) });
  }
  return {
    problems,
    pages: entries.map((f) => ({ kind: path.basename(f).startsWith("page") ? "page" : "route", url: urlOf(appDir, f), file: rel(f) })),
    layouts: layouts.map((f) => ({ kind: "layout", url: urlOf(appDir, f), file: rel(f) })),
  };
}

module.exports = { analyse, urlOf };

if (require.main === module) {
  const appDir = path.join(__dirname, "..", "src", "app");
  if (!fs.existsSync(appDir)) { console.error(`check-routes: ${appDir} not found`); process.exit(2); }
  const r = analyse(appDir);
  if (process.argv.includes("--list")) {
    for (const x of [...r.pages, ...r.layouts].sort((a, b) => a.url.localeCompare(b.url) || a.kind.localeCompare(b.kind))) console.log(`${x.kind.padEnd(6)} ${x.url.padEnd(46)} ${x.file}`);
  }
  if (r.problems.length) {
    console.error("\ncheck-routes: ROUTE CONFLICTS\n");
    for (const p of r.problems) {
      console.error(`  [${p.kind}] ${p.url}`);
      for (const f of p.files) console.error(`      - ${f}`);
    }
    console.error("\nKeep the file inside the right route group, merge anything that only exists in the other one, delete the redundant file,\nthen remove the .next folder and start again.\n");
    process.exit(1);
  }
  console.log(`check-routes: OK (${r.pages.length} pages/routes, ${r.layouts.length} layouts, no conflicts)`);
}
