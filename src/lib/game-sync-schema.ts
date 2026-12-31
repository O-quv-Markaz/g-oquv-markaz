import { z } from "zod";
import { LEVELS } from "./game-core";
import { matchConfigSchema, teamSchema } from "./game-schema";

/**
 * What the offline app sends when the internet is back. Every record carries a client UUID: the server keeps it (clientId) and a record that
 * arrives a second time is answered "duplicate" and never makes a second row.
 */
const uuid = z.string().uuid();
export const syncQuestionSchema = z.object({
  clientId: uuid, category: z.string().trim().min(1).max(40), level: z.enum(LEVELS), text: z.string().trim().min(1).max(500), answer: z.string().trim().min(1).max(300),
  options: z.array(z.string().max(100)).max(10).default([]), difficulty: z.number().int().min(1).max(5), points: z.number().int().min(100).max(500),
});
export const questionsOpSchema = z.object({ type: z.literal("questions"), clientId: uuid, items: z.array(syncQuestionSchema).min(1).max(2000) });
export const prizesOpSchema = z.object({ type: z.literal("prizes"), clientId: uuid, names: z.array(z.string().trim().min(1).max(60)).min(1).max(100) });
export const competitionOpSchema = z.object({
  type: z.literal("competition"), clientId: uuid,
  title: z.string().trim().min(1).max(120), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), description: z.string().trim().max(1000).default(""), level: z.enum(LEVELS),
  status: z.enum(["ACTIVE", "FINISHED"]),
  teams: z.array(teamSchema.extend({ clientId: uuid })).min(2).max(9),
  matches: z.array(z.object({ clientId: uuid, type: z.enum(["JEOPARDY", "TUG", "RACE", "WHEEL"]), status: z.enum(["PENDING", "FINISHED"]), config: matchConfigSchema, state: z.record(z.string(), z.unknown()), order: z.number().int().min(0).max(100) })).max(40),
  awards: z.array(z.object({ clientId: uuid, prizeName: z.string().trim().min(1).max(80), teamClientId: uuid.optional(), studentId: z.string().min(1).optional() })).max(100),
});
export const opSchema = z.discriminatedUnion("type", [questionsOpSchema, prizesOpSchema, competitionOpSchema]);
export const syncRequestSchema = z.object({ ops: z.array(opSchema).min(1).max(50) });
export type SyncOp = z.infer<typeof opSchema>;
export type CompetitionOp = z.infer<typeof competitionOpSchema>;
export type QuestionsOp = z.infer<typeof questionsOpSchema>;

export type SyncStatus = "ok" | "duplicate" | "rejected";
export interface SyncResult { clientId: string; status: SyncStatus; code?: string; created?: number }
