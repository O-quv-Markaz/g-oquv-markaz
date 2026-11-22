import type { GroupFormValues } from "@/components/admin/GroupForm";
import type { GroupView } from "./queries";
import { DEFAULT_WINDOWS, localDateKey } from "./schedule";

export function groupToFormValues(g: GroupView): GroupFormValues {
  return {
    name: g.name, level: g.level ?? "A1", description: g.description ?? "", teacherId: g.teacherId ?? "", room: g.room ?? "",
    capacity: g.capacity, monthlyFee: g.monthlyFee, startDate: localDateKey(new Date(g.startDate)), endDate: g.endDate ? localDateKey(new Date(g.endDate)) : "",
    status: g.status === "PLANNED" ? "PLANNED" : "ACTIVE",
    checkInOpensMinutesBefore: g.checkInOpensMinutesBefore, checkInClosesMinutesAfter: g.checkInClosesMinutesAfter,
    checkOutOpensMinutesBefore: g.checkOutOpensMinutesBefore, checkOutClosesMinutesAfter: g.checkOutClosesMinutesAfter,
    checkOutPolicy: g.checkOutPolicy === "FLAG_ONLY" ? "FLAG_ONLY" : "REQUIRED",
    schedule: g.schedule.map((s) => ({ weekday: s.weekday, startTime: s.startTime, endTime: s.endTime })),
  };
}

export const defaultGroupValues = (defaults?: { windows?: typeof DEFAULT_WINDOWS; policy?: "REQUIRED" | "FLAG_ONLY" }): GroupFormValues => ({
  name: "", level: "A1", description: "", teacherId: "", room: "", capacity: 12, monthlyFee: 500000, // overridden by Settings -> Payments and prices on the "new group" page
  startDate: localDateKey(new Date()), endDate: "", status: "ACTIVE", ...(defaults?.windows ?? DEFAULT_WINDOWS), checkOutPolicy: defaults?.policy ?? "REQUIRED", schedule: [],
});
