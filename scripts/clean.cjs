#!/usr/bin/env node
/** Cross-platform "rm -rf .next" (also the TypeScript incremental cache that points into it). */
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
for (const p of [".next", "tsconfig.tsbuildinfo"]) {
  fs.rmSync(path.join(root, p), { recursive: true, force: true });
  console.log(`removed ${p}`);
}
