import { PrismaClient } from "@prisma/client";

/**
 * SQLite (development) has a single writer: with several connections two concurrent writes fight over the file lock and
 * one fails after 5 s. One connection makes concurrent requests queue inside Prisma instead. PostgreSQL URLs are untouched.
 */
function datasourceUrl(): string | undefined {
  const url = process.env.DATABASE_URL;
  if (!url || !url.startsWith("file:") || url.includes("connection_limit")) return undefined;
  return `${url}${url.includes("?") ? "&" : "?"}connection_limit=1&socket_timeout=30`;
}

const g = globalThis as unknown as { prisma?: PrismaClient };
export const db = g.prisma ?? new PrismaClient({ datasourceUrl: datasourceUrl() });
if (process.env.NODE_ENV !== "production") g.prisma = db;
