import { z } from "zod";
import { dateOfBirth, fullName, optionalEmail, optionalPhone, phone } from "./validation";
import { timeToMinutes } from "./schedule";

export const LEVELS = ["A1", "A2", "B1", "B2", "C1"] as const;
const bio = z.string().trim().max(300, "bioLong").optional().transform((v) => v || null);

export const teacherSchema = z.object({ fullName, phone, email: optionalEmail, bio });

export const studentSchema = z.object({
  fullName,
  phone,
  email: optionalEmail,
  dateOfBirth,
  guardianPhone: optionalPhone,
  groupId: z.string().trim().optional().transform((v) => v || null),
});

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const time = z.string().regex(TIME_RE, "timeInvalid");
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dateInvalid");

export const slotSchema = z
  .object({ weekday: z.number().int().min(0).max(6), startTime: time, endTime: time })
  .refine((s) => !TIME_RE.test(s.startTime) || !TIME_RE.test(s.endTime) || timeToMinutes(s.endTime) > timeToMinutes(s.startTime), { path: ["endTime"], message: "endBeforeStart" });

const minutes = z.number({ error: "minutesInvalid" }).int("minutesInvalid").min(0, "minutesInvalid").max(180, "minutesInvalid");

export const groupSchema = z
  .object({
    name: z.string({ error: "groupNameRequired" }).trim().min(2, "groupNameRequired").max(60, "groupNameLong"),
    level: z.enum(LEVELS, { error: "levelRequired" }),
    description: z.string().trim().max(300, "bioLong").optional().transform((v) => v || null),
    teacherId: z.string().trim().optional().transform((v) => v || null),
    room: z.string().trim().max(40, "roomLong").optional().transform((v) => v || null),
    capacity: z.number({ error: "capacityInvalid" }).int("capacityInvalid").min(1, "capacityInvalid").max(60, "capacityInvalid"),
    monthlyFee: z.number({ error: "feeInvalid" }).int("feeInvalid").min(0, "feeInvalid").max(100_000_000, "feeInvalid"),
    startDate: dateKey,
    endDate: z.string().optional().transform((v) => v || null).pipe(dateKey.nullable()),
    status: z.enum(["PLANNED", "ACTIVE"]),
    checkInOpensMinutesBefore: minutes,
    checkInClosesMinutesAfter: minutes,
    checkOutOpensMinutesBefore: minutes,
    checkOutClosesMinutesAfter: minutes,
    checkOutPolicy: z.enum(["REQUIRED", "FLAG_ONLY"]).default("REQUIRED"),
    schedule: z.array(slotSchema).min(1, "scheduleRequired").max(14, "scheduleMany"),
  })
  .refine((g) => !g.endDate || g.endDate >= g.startDate, { path: ["endDate"], message: "endDateBeforeStart" });

export type GroupInput = z.input<typeof groupSchema>;

export const transferSchema = z.object({
  studentId: z.string().min(1),
  toGroupId: z.string().min(1),
  note: z.string().trim().max(200, "noteLong").optional().transform((v) => v || null),
});
