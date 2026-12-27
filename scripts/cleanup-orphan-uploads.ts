/**
 * Finds uploaded files (homework `h/…`, library `m/…`) that are attached to nothing and are older than 7 days.
 *   pnpm uploads:orphans                 only LISTS them (nothing is deleted)
 *   pnpm uploads:orphans -- --delete     lists them, then deletes exactly that list
 *   --days=N                             change the age limit (default 7)
 */
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { deleteOrphans, findOrphans, ORPHAN_DAYS } from "../src/lib/orphan-uploads";

const db = new PrismaClient();
const root = path.resolve(process.env.STORAGE_DIR ?? "./storage");
const days = Number(process.argv.find((a) => a.startsWith("--days="))?.slice(7)) || ORPHAN_DAYS;

async function main() {
  const list = await findOrphans(root, db as never, new Date(), days);
  const mb = (n: number) => (n / 1024 / 1024).toFixed(2);
  console.log(`Storage: ${root}\nFiles attached to nothing and older than ${days} days: ${list.length} (${mb(list.reduce((n, o) => n + o.size, 0))} MB)`);
  for (const o of list) console.log(`  ${o.key}  ${mb(o.size)} MB  ${o.modifiedAt.slice(0, 10)}`);
  if (!process.argv.includes("--delete")) { if (list.length) console.log("\nNothing was deleted. Run again with --delete to delete exactly this list."); return; }
  console.log(`\nDeleted: ${await deleteOrphans(root, list)}`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); }).finally(() => db.$disconnect());
