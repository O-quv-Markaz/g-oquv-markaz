"use server";

import { z } from "zod";
import { adminActor } from "@/lib/action-utils";
import { savePaySettings } from "@/lib/pay-settings";
import { createStaff, resetStaffPassword, setStaffActive } from "@/lib/users-admin";

const id = z.string().min(1).max(60);
const bad = { ok: false as const, code: "invalid" as const };
const no = { ok: false as const, code: "forbidden" as const };
export async function savePaySettingsAction(input: unknown) { const u = await adminActor(); return u ? savePaySettings(u, input) : no; }
export async function createStaffAction(input: unknown) { const u = await adminActor(); return u ? createStaff(u, input) : no; }
export async function setStaffActiveAction(userId: unknown, active: unknown) { const u = await adminActor(); const i = id.safeParse(userId); return !u ? no : i.success && typeof active === "boolean" ? setStaffActive(u, i.data, active) : bad; }
export async function resetStaffPasswordAction(userId: unknown) { const u = await adminActor(); const i = id.safeParse(userId); return !u ? no : i.success ? resetStaffPassword(u, i.data) : bad; }
