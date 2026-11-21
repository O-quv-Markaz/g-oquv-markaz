import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const APP = path.resolve(__dirname, "../app");

function walk(dir: string, out: string[] = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

/** URL a page/route file resolves to: route groups "(x)" and parallel slots "@x" do not appear in it. */
function urlOf(file: string) {
  const rel = path.relative(APP, path.dirname(file)).split(path.sep);
  return "/" + rel.filter((s) => !/^\(.*\)$/.test(s) && !s.startsWith("@")).join("/");
}

describe("app router", () => {
  const files = walk(APP);
  const entries = files.filter((f) => /^(page|route)\.(t|j)sx?$/.test(path.basename(f)));

  it("never has two pages or routes that resolve to the same URL (Next refuses to start)", () => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const f of entries) {
      const url = urlOf(f);
      const prev = seen.get(url);
      if (prev) clashes.push(`${url}: ${path.relative(APP, prev)} <-> ${path.relative(APP, f)}`);
      seen.set(url, f);
    }
    expect(clashes).toEqual([]);
  });

  it("has no page and route handler in the same folder", () => {
    for (const f of entries) {
      const dir = path.dirname(f);
      const names = fs.readdirSync(dir).filter((n) => /^(page|route)\./.test(n));
      expect(names.length, dir).toBe(1);
    }
  });

  it("keeps the student dashboard inside the (student) group only", () => {
    const dashboards = entries.filter((f) => urlOf(f) === "/[locale]/dashboard");
    expect(dashboards.map((f) => path.relative(APP, f))).toEqual([path.join("[locale]", "(student)", "dashboard", "page.tsx")]);
  });
});
