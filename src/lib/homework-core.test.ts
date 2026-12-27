import { describe, expect, it } from "vitest";
import { canChangeStatus, canResubmit, cleanLink, compareForStudent, dueState, fmtDue, hasContent, judgeSubmit, parseHwKey, percentOfMax, queueState, studentProgress, studentStatus, submitRate, validateScore } from "./homework-core";
import { homeworkXp, dedupeKeyFor, clampAward, XP_AMOUNTS } from "./xp-core";

const d = (iso: string) => new Date(`${iso}+05:00`);
const NOW = d("2026-12-28T10:00:00");

describe("judgeSubmit", () => {
  const base = { status: "PUBLISHED", dueAt: d("2026-12-28T12:00:00"), allowLate: true };
  it("on time, at the deadline, late", () => {
    expect(judgeSubmit(base, NOW)).toEqual({ ok: true, isLate: false });
    expect(judgeSubmit(base, d("2026-12-28T12:00:00"))).toEqual({ ok: true, isLate: false });
    expect(judgeSubmit(base, d("2026-12-28T12:00:01"))).toEqual({ ok: true, isLate: true });
  });
  it("late is refused when not allowed; no deadline is never late", () => {
    expect(judgeSubmit({ ...base, allowLate: false }, d("2026-12-29T00:00:00"))).toEqual({ ok: false, code: "pastDeadline" });
    expect(judgeSubmit({ ...base, dueAt: null }, d("2030-01-01T00:00:00"))).toEqual({ ok: true, isLate: false });
  });
  it("closed and draft accept nothing", () => {
    expect(judgeSubmit({ ...base, status: "CLOSED" }, NOW)).toEqual({ ok: false, code: "closed" });
    expect(judgeSubmit({ ...base, status: "DRAFT" }, NOW)).toEqual({ ok: false, code: "notPublished" });
  });
});

describe("resubmission and status changes", () => {
  it("can resubmit until graded", () => {
    expect(["SUBMITTED", "LATE", "RETURNED", null].every((s) => canResubmit(s))).toBe(true);
    expect(canResubmit("GRADED")).toBe(false);
  });
  it("allowed assignment status changes", () => {
    expect(canChangeStatus("DRAFT", "PUBLISHED", 0)).toBe(true);
    expect(canChangeStatus("DRAFT", "CLOSED", 0)).toBe(false);
    expect(canChangeStatus("PUBLISHED", "CLOSED", 5)).toBe(true);
    expect(canChangeStatus("PUBLISHED", "DRAFT", 0)).toBe(true);
    expect(canChangeStatus("PUBLISHED", "DRAFT", 1)).toBe(false);
    expect(canChangeStatus("CLOSED", "PUBLISHED", 3)).toBe(true);
    expect(canChangeStatus("CLOSED", "DRAFT", 0)).toBe(false);
  });
});

describe("validateScore", () => {
  it("whole numbers from 0 to the maximum", () => {
    expect(validateScore(0, 20)).toEqual({ ok: true, score: 0 });
    expect(validateScore(20, 20)).toEqual({ ok: true, score: 20 });
    expect(validateScore(21, 20)).toEqual({ ok: false, code: "scoreTooHigh" });
    for (const bad of [-1, 2.5, NaN, Infinity, "5", null, undefined]) expect(validateScore(bad, 20)).toEqual({ ok: false, code: "scoreInvalid" });
  });
  it("percent of the maximum", () => { expect(percentOfMax(15, 20)).toBe(75); expect(percentOfMax(1, 0)).toBe(0); });
});

describe("text and links", () => {
  it("links are http(s) only", () => {
    expect(cleanLink("")).toEqual({ ok: true, url: null });
    expect(cleanLink("https://docs.google.com/x")).toMatchObject({ ok: true });
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "ftp://x.y", "https://user:pw@x.y", "not a url", "https://x.y/" + "a".repeat(600)]) expect(cleanLink(bad)).toEqual({ ok: false });
  });
  it("something must be sent", () => {
    expect(hasContent("", null, 0)).toBe(false);
    expect(hasContent("  ", null, 0)).toBe(false);
    expect(hasContent("", "https://x.y", 0)).toBe(true);
    expect(hasContent("", null, 1)).toBe(true);
  });
});

describe("what the student sees", () => {
  const a = { status: "PUBLISHED", dueAt: d("2026-12-29T10:00:00") };
  it("status", () => {
    expect(studentStatus(a, null, NOW)).toBe("TODO");
    expect(studentStatus(a, null, d("2026-12-30T10:00:00"))).toBe("OVERDUE");
    expect(studentStatus({ ...a, status: "CLOSED" }, null, NOW)).toBe("MISSED");
    expect(studentStatus(a, { status: "SUBMITTED" }, NOW)).toBe("SUBMITTED");
    expect(studentStatus(a, { status: "LATE" }, NOW)).toBe("LATE");
    expect(studentStatus(a, { status: "RETURNED" }, NOW)).toBe("RETURNED");
    expect(studentStatus(a, { status: "GRADED" }, NOW)).toBe("GRADED");
  });
  it("sorting: to do (nearest deadline first, none last), waiting, graded, missed", () => {
    const mk = (status: string, due: string | null) => ({ status: status as never, dueAt: due ? d(due) : null, publishedAt: null });
    const rows = [mk("GRADED", "2026-12-20T10:00:00"), mk("MISSED", "2026-12-10T10:00:00"), mk("TODO", null), mk("TODO", "2027-01-05T10:00:00"), mk("SUBMITTED", "2026-12-29T10:00:00"), mk("OVERDUE", "2026-12-27T10:00:00"), mk("RETURNED", "2026-12-30T10:00:00"), mk("TODO", "2026-12-28T20:00:00")];
    const sorted = [...rows].sort(compareForStudent).map((r) => `${r.status}:${r.dueAt ? r.dueAt.toISOString().slice(0, 10) : "none"}`);
    expect(sorted).toEqual(["OVERDUE:2026-12-27", "TODO:2026-12-28", "RETURNED:2026-12-30", "TODO:2027-01-05", "TODO:none", "SUBMITTED:2026-12-29", "GRADED:2026-12-20", "MISSED:2026-12-10"]);
  });
  it("due state", () => {
    expect(dueState(null, NOW)).toBe("none");
    expect(dueState(d("2026-12-28T09:00:00"), NOW)).toBe("overdue");
    expect(dueState(d("2026-12-29T09:00:00"), NOW)).toBe("soon");
    expect(dueState(d("2026-12-31T09:00:00"), NOW)).toBe("later");
  });
});

describe("teacher queue and stats", () => {
  it("queue state", () => {
    expect(queueState(null)).toBe("MISSING");
    expect(queueState({ status: "SUBMITTED" })).toBe("TO_REVIEW");
    expect(queueState({ status: "LATE" })).toBe("TO_REVIEW");
    expect(queueState({ status: "RETURNED" })).toBe("RETURNED");
    expect(queueState({ status: "GRADED" })).toBe("GRADED");
  });
  it("submit rate and student progress", () => {
    expect(submitRate(3, 4)).toBe(75);
    expect(submitRate(0, 0)).toBeNull();
    expect(submitRate(9, 4)).toBe(100);
    expect(studentProgress([])).toMatchObject({ total: 0, submitRate: null, averagePercent: null });
    expect(studentProgress([{ maxScore: 100, submitted: true, score: 80 }, { maxScore: 20, submitted: true, score: 10 }, { maxScore: 10, submitted: false, score: null }, { maxScore: 10, submitted: true, score: null }]))
      .toEqual({ total: 4, submitted: 3, submitRate: 75, graded: 2, averagePercent: 65 });
  });
});

describe("keys, dates", () => {
  const hex = "0123456789abcdef0123456789abcdef";
  it("only h/<owner>/<32 hex>.<ext>", () => {
    expect(parseHwKey(`h/u1/${hex}.pdf`)).toEqual({ ownerId: "u1", ext: "pdf" });
    for (const bad of [`m/u1/${hex}.pdf`, `h/u1/${hex}.exe`, `h/../${hex}.pdf`, `h/u1/xyz.pdf`, `h/u1/${hex}.pdf/../x`, `/h/u1/${hex}.pdf`]) expect(parseHwKey(bad)).toBeNull();
  });
  it("Tashkent time in notification texts", () => {
    expect(fmtDue(new Date("2026-12-28T13:30:00Z"))).toBe("28.12.2026 18:30");
    expect(fmtDue(null)).toBe("");
  });
});

describe("homework XP", () => {
  it("10 for finishing, up to 10 more by score; once per assignment; capped per day", () => {
    expect(homeworkXp(0, 100)).toBe(10);
    expect(homeworkXp(50, 100)).toBe(15);
    expect(homeworkXp(100, 100)).toBe(20);
    expect(homeworkXp(500, 100)).toBe(20); // never above the maximum
    expect(homeworkXp(1, 0)).toBe(10);
    expect(XP_AMOUNTS.HOMEWORK_COMPLETE + XP_AMOUNTS.HOMEWORK_SCALED_MAX).toBe(20);
    expect(dedupeKeyFor("HOMEWORK", "u", "a1", "2026-12-28")).toBe(dedupeKeyFor("HOMEWORK", "u", "a1", "2027-01-05")); // same key on another day
    expect(clampAward("HOMEWORK", 20, 50)).toBe(10);
  });
});
