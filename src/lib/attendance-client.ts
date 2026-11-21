import { phaseOf, type Phase } from "./attendance-core";
import type { WindowsIso } from "./attendance-types";

/** Phase of a lesson from its serialized windows (used by client components with the server-synced clock). */
export function phaseFromIso(l: { cancelled: boolean; windows: WindowsIso }, now: Date): Phase {
  return phaseOf({
    cancelled: l.cancelled,
    windows: { checkInOpensAt: new Date(l.windows.checkInOpensAt), checkInClosesAt: new Date(l.windows.checkInClosesAt), checkOutOpensAt: new Date(l.windows.checkOutOpensAt), checkOutClosesAt: new Date(l.windows.checkOutClosesAt) },
  }, now);
}
