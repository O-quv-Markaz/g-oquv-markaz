import "server-only";
import type { Prisma } from "@prisma/client";
import { redactMetadata } from "./audit-core";
import { db } from "./db";

type Client = Prisma.TransactionClient | typeof db;

/** Writes one audit entry. Never put passwords or other secrets in metadata. */
export async function audit(
  entry: { actorId: string; action: string; entityType: string; entityId: string; metadata?: Record<string, unknown> },
  client: Client = db,
) {
  await client.auditLog.create({
    // defense in depth: secrets never reach the log
    data: { ...entry, metadata: JSON.stringify(redactMetadata(entry.metadata ?? {})) },
  });
}
