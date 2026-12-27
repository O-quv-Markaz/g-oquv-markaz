import { PrismaClient } from "@prisma/client";

/**
 * Database tests need a live PostgreSQL server: set TEST_DATABASE_URL (see .env.example), e.g.
 *   postgresql://ziyora:ziyora_dev@localhost:5432/ziyora_test
 * Each test file works in its own throw-away schema (a copy of the migrations), created by `prisma migrate deploy` and
 * dropped afterwards, so files run in parallel and the real data is never touched. Without TEST_DATABASE_URL the
 * database test files are skipped (see vitest.config.ts); the pure unit tests still run.
 */
export function createTestSchema(label: string): { url: string; drop: () => Promise<void> } {
  const base = process.env.TEST_DATABASE_URL;
  if (!base) throw new Error("TEST_DATABASE_URL is not set: database tests need a PostgreSQL server (see README, 'Tests').");
  const schema = `t_${label.replace(/[^a-z0-9]/gi, "_")}_${process.pid}_${Date.now()}`.toLowerCase();
  const u = new URL(base);
  u.searchParams.set("schema", schema);
  return {
    url: u.toString(),
    async drop() {
      const admin = new PrismaClient({ datasourceUrl: base });
      try { await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); } finally { await admin.$disconnect(); }
    },
  };
}
