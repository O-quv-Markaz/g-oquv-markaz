import { PrismaClient } from "@prisma/client";

/**
 * PostgreSQL is the only supported database (Step 2B). The `file:` branch below is a leftover from the SQLite days
 * and does nothing for a postgresql:// URL; it is kept only so an old local .env fails with Prisma's own clear error.
 */
function datasourceUrl(): string | undefined {
  const url = process.env.DATABASE_URL;
  if (!url || !url.startsWith("file:") || url.includes("connection_limit")) return undefined;
  return `${url}${url.includes("?") ? "&" : "?"}connection_limit=1&socket_timeout=30`;
}

const g = globalThis as unknown as { prisma?: PrismaClient };
export const db = g.prisma ?? new PrismaClient({ datasourceUrl: datasourceUrl() });
if (process.env.NODE_ENV !== "production") g.prisma = db;
