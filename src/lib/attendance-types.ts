/** Serializable shapes shared by server loaders and client components (dates are ISO strings). */
import type { Phase } from "./attendance-core";

export type CellState = "present" | "late" | "absent" | "excused" | "cancelled" | "notyet" | "na";

export interface WindowsIso { checkInOpensAt: string; checkInClosesAt: string; checkOutOpensAt: string; checkOutClosesAt: string }
export interface LocEvidence { status: string; distance: number | null; review: string | null }

export interface BoardStudent {
  id: string; name: string; avatarUrl: string | null;
  attendanceId: string | null;
  status: "PRESENT" | "ABSENT" | "EXCUSED" | null;
  source: string | null;
  checkInAt: string | null; lateMinutes: number; checkOutAt: string | null; noCheckOut: boolean; note: string | null;
  locIn: LocEvidence | null; locOut: LocEvidence | null;
}
export interface BoardLesson {
  key: string; groupId: string; groupName: string; scheduleId: string; dateKey: string; startTime: string; endTime: string;
  room: string | null; teacherName: string | null; startsAt: string; endsAt: string; windows: WindowsIso;
  phase: Phase; cancelled: boolean; cancelReason: string | null;
  checkedIn: number; total: number; students: BoardStudent[];
}
export interface Board { now: string; today: string; lessons: BoardLesson[] }

export interface SheetLesson { key: string; scheduleId: string; dateKey: string; startTime: string; endTime: string; cancelled: boolean; cancelReason: string | null; percent: number | null }
export interface SheetCell { state: CellState; lateMinutes: number; flagged: boolean; noCheckOut: boolean; note: string | null; source: string | null; status: string | null }
export interface SheetStudent { id: string; name: string; avatarUrl: string | null; percent: number | null; cells: Record<string, SheetCell> }
export interface Sheet { month: string; groupId: string; groupName: string; lessons: SheetLesson[]; students: SheetStudent[]; now: string }

export interface DayItem { status: "PRESENT" | "ABSENT" | "EXCUSED" | "UPCOMING" | "CANCELLED"; late: number; groupName: string; startTime: string; endTime: string; checkInAt: string | null; checkOutAt: string | null; noCheckOut: boolean; flagged: boolean }
export interface StudentAttendanceData {
  month: string; today: string;
  percent: number | null; streak: number;
  totals: { present: number; late: number; absent: number; excused: number };
  days: Record<string, DayItem[]>;
  recent: (DayItem & { dateKey: string })[];
}

export interface CardLesson { key: string; groupName: string; dateKey: string; startTime: string; endTime: string; startsAt: string; endsAt: string; windows: WindowsIso; cancelled: boolean }
export interface CardRecord { status: string; checkInAt: string | null; checkOutAt: string | null; lateMinutes: number; noCheckOut: boolean }
export interface StudentCardData { now: string; lessons: CardLesson[]; records: Record<string, CardRecord> }

export interface Summary {
  today: { percent: number | null; present: number; absent: number };
  week: { percent: number | null };
  absentStreak: { studentId: string; name: string; groupName: string; run: number }[];
}
