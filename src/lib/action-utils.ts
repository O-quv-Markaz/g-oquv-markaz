import "server-only";
import { userForAction, type CurrentUser } from "./session";

export type Fail = { ok: false; errors: Record<string, string> };
export const fail = (key: string, field = "form", extra: Record<string, unknown> = {}): Fail & Record<string, unknown> => ({
  ok: false,
  errors: { [field]: key },
  ...extra,
});

/** Active ADMIN or TEACHER who has already set their own password. */
export const staffActor = (): Promise<CurrentUser | null> => userForAction(["ADMIN", "TEACHER"]);
export const adminActor = (): Promise<CurrentUser | null> => userForAction(["ADMIN"]);

export const maskPhone = (p: string) => `${p.slice(0, 4)} ** *** ** ${p.slice(-2)}`;
