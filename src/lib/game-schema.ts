import { z } from "zod";
import { GAME_TYPES, LEVELS } from "./game-core";

const text = (max: number) => z.string().trim().min(1).max(max);
export const levelSchema = z.enum(LEVELS);
export const competitionSchema = z.object({ title: text(120), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), description: z.string().trim().max(1000).default(""), level: levelSchema });
export const questionSchema = z.object({
  id: z.string().optional(), categoryId: z.string().min(1), level: levelSchema, difficulty: z.number().int().min(1).max(5), points: z.number().int().min(100).max(500),
  text: text(500), answer: text(300),
});
export const teamSchema = z.object({
  name: text(40), color: z.string().regex(/^#[0-9a-fA-F]{6}$/), startScore: z.number().int().min(-1000).max(100000).default(0),
  sourceGroupId: z.string().nullish(), studentIds: z.array(z.string()).max(60),
});
export const teamsSchema = z.array(teamSchema).min(2).max(9);
export const bookQuestionsSchema = z.object({ bookId: z.string().min(1), levelFrom: z.number().int().min(1).max(60), levelTo: z.number().int().min(1).max(60), level: levelSchema, categoryId: z.string().min(1) });
export const matchConfigSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("JEOPARDY"), categoryIds: z.array(z.string()).min(2).max(6), rows: z.number().int().min(1).max(5).default(5), bonus: z.boolean().default(false), penalty: z.boolean().default(false), timer: z.number().int().min(0).max(300).default(30) }),
  z.object({ type: z.literal("TUG"), teamIds: z.array(z.string()).length(2), questions: z.number().int().min(1).max(50).default(15), steps: z.number().int().min(1).max(15).default(5), categoryIds: z.array(z.string()).max(12).default([]), timer: z.number().int().min(0).max(300).default(30) }),
  z.object({ type: z.literal("RACE"), teamIds: z.array(z.string()).min(2).max(6), questions: z.number().int().min(1).max(60).default(20), finish: z.number().int().min(3).max(40).default(10), categoryIds: z.array(z.string()).max(12).default([]), timer: z.number().int().min(0).max(300).default(30) }),
  z.object({ type: z.literal("WHEEL"), source: z.enum(["TEAMS", "STUDENTS", "CATEGORIES", "PRIZES", "CUSTOM"]), custom: z.array(z.string().trim().min(1).max(60)).max(60).default([]), removeChosen: z.boolean().default(false) }),
]);
export type MatchConfig = z.infer<typeof matchConfigSchema>;
export const gameTypeSchema = z.enum(GAME_TYPES);
