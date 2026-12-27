import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vitest/config";

// Database tests (they import src/test/test-db.ts) need a live PostgreSQL server: set TEST_DATABASE_URL.
// Without it those files are skipped (listed below) and only the pure unit tests run.
const libDir = path.join(__dirname, "src", "lib");
const dbTests = fs.readdirSync(libDir).filter((f) => f.endsWith(".test.ts") && fs.readFileSync(path.join(libDir, f), "utf8").includes("test/test-db")).map((f) => `src/lib/${f}`);
const hasPg = Boolean(process.env.TEST_DATABASE_URL);
if (!hasPg && dbTests.length) console.warn(`\n[vitest] TEST_DATABASE_URL is not set: skipping ${dbTests.length} database test files (they need PostgreSQL, see README "Tests").\n`);

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src"), "server-only": path.resolve(__dirname, "src/test/server-only-stub.ts") } },
  test: { environment: "node", include: ["src/**/*.test.ts"], exclude: hasPg ? ["**/node_modules/**"] : ["**/node_modules/**", ...dbTests], testTimeout: 30_000, hookTimeout: 60_000 },
});
