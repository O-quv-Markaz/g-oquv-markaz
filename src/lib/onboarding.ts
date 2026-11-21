import { z } from "zod";

export type QuestionType = "single" | "multi";
export interface Question {
  key: string;
  type: QuestionType;
  optional?: boolean;
  options: readonly string[];
  /** single-choice option that reveals a free-text field */
  otherOption?: string;
}

export const QUESTIONS: readonly Question[] = [
  { key: "reasons", type: "multi", options: ["abroad", "job", "exam", "university", "travel", "foreigners", "school", "it", "fun"] },
  { key: "currentLevel", type: "single", options: ["beginner", "A1", "A2", "B1", "B2", "C1", "unknown"] },
  { key: "targetLevel", type: "single", options: ["A2", "B1", "B2", "C1", "fluent"] },
  { key: "futureGoal", type: "single", options: ["study_abroad", "work_abroad", "job_uz", "business", "teacher", "it_career", "other"], otherOption: "other" },
  { key: "skills", type: "multi", options: ["speaking", "listening", "reading", "writing", "vocabulary", "grammar", "pronunciation"] },
  { key: "learningStyle", type: "multi", options: ["videos", "games", "flashcards", "texts", "speaking", "music", "quizzes"] },
  { key: "priorStudy", type: "single", options: ["never", "school", "course", "self"] },
  { key: "weeklyTime", type: "single", options: ["lt2", "2to4", "4to7", "7plus"] },
  { key: "studyTime", type: "single", options: ["morning", "afternoon", "evening"] },
  { key: "dailyGoal", type: "single", options: ["10", "15", "20", "30"] },
  { key: "source", type: "single", optional: true, options: ["instagram", "telegram", "friends", "school", "poster", "other"] },
];

export const QUESTION_KEYS = QUESTIONS.map((q) => q.key);
export const FUTURE_GOAL_OTHER_KEY = "futureGoalOther";

export type AnswerValue = string | string[];
export type Answers = Record<string, AnswerValue>;

export function getQuestion(key: string) {
  return QUESTIONS.find((q) => q.key === key);
}

/** Validates one answer against its question definition. Returns normalized value or null. */
export function parseAnswer(key: string, raw: unknown): AnswerValue | null {
  if (key === FUTURE_GOAL_OTHER_KEY) {
    const r = z.string().trim().max(120).safeParse(raw);
    return r.success ? r.data : null;
  }
  const q = getQuestion(key);
  if (!q) return null;
  const allowed = new Set(q.options);
  if (q.type === "single") {
    return typeof raw === "string" && allowed.has(raw) ? raw : null;
  }
  if (!Array.isArray(raw)) return null;
  const unique = [...new Set(raw)];
  return unique.every((v): v is string => typeof v === "string" && allowed.has(v)) ? (unique as string[]) : null;
}

export function isAnswered(q: Question, a: Answers): boolean {
  const v = a[q.key];
  if (q.type === "multi") return Array.isArray(v) && v.length > 0;
  if (!v) return false;
  if (q.otherOption && v === q.otherOption) return !!String(a[FUTURE_GOAL_OTHER_KEY] ?? "").trim();
  return true;
}

export function missingRequired(a: Answers): string[] {
  return QUESTIONS.filter((q) => !q.optional && !isAnswered(q, a)).map((q) => q.key);
}

export const LEVELS = ["beginner", "A1", "A2", "B1", "B2", "C1", "fluent"] as const;
/** 0..1 progress between current and target level (mock until real assessments exist). */
export function levelIndex(l: string | undefined): number {
  const i = LEVELS.indexOf(l as (typeof LEVELS)[number]);
  return i < 0 ? 0 : i;
}
