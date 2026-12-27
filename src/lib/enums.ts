import { z } from "zod";

// Enum-like values stored as strings in the DB (portable SQLite <-> PostgreSQL).
export const Role = z.enum(["STUDENT", "TEACHER", "ADMIN", "PARENT"]);
export const AttendanceStatus = z.enum(["PRESENT", "LATE", "ABSENT", "EXCUSED"]);
export const PaymentStatus = z.enum(["PENDING", "PAID", "OVERDUE"]);
export const MaterialKind = z.enum(["TEXTBOOK", "GUIDE", "METHOD"]);

export type Role = z.infer<typeof Role>;
