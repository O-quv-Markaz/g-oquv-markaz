import type { GroupFormValues } from "@/components/admin/GroupForm";
import type { GroupView } from "./queries";
import { localDateKey } from "./schedule";

export function groupToFormValues(g: GroupView): GroupFormValues {
  return {
    name: g.name, level: g.level ?? "A1", description: g.description ?? "", teacherId: g.teacherId ?? "", room: g.room ?? "",
    capacity: g.capacity, monthlyFee: g.monthlyFee, startDate: localDateKey(new Date(g.startDate)), endDate: g.endDate ? localDateKey(new Date(g.endDate)) : "",
    status: g.status === "PLANNED" ? "PLANNED" : "ACTIVE",
    checkInOpensMinutesBefore: g.checkInOpensMinutesBefore, checkInClosesMinutesAfter: g.checkInClosesMinutesAfter,
    checkOutOpensMinutesBefore: g.checkOutOpensMinutesBefore, checkOutClosesMinutesAfter: g.checkOutClosesMinutesAfter,
    schedule: g.schedule.map((s) => ({ weekday: s.weekday, startTime: s.startTime, endTime: s.endTime })),
  };
}
