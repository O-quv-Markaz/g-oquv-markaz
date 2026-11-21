import { z } from "zod";
import { normalizeUzPhone } from "./phone";
import { REGIONS } from "./regions";

/**
 * Error messages are i18n keys under the "validation" namespace.
 * The client and server share these schemas; the UI translates the key.
 */
export const phone = z
  .string({ error: "phoneRequired" })
  .trim()
  .min(1, "phoneRequired")
  .transform((v, ctx) => {
    const n = normalizeUzPhone(v);
    if (!n) ctx.addIssue({ code: "custom", message: "phoneInvalid" });
    return n ?? z.NEVER;
  });

export const optionalPhone = z
  .string()
  .trim()
  .optional()
  .transform((v, ctx) => {
    if (!v) return null;
    const n = normalizeUzPhone(v);
    if (!n) ctx.addIssue({ code: "custom", message: "phoneInvalid" });
    return n ?? z.NEVER;
  });

export const optionalEmail = z
  .string()
  .trim()
  .toLowerCase()
  .optional()
  .transform((v) => v || null)
  .pipe(z.string().email("emailInvalid").max(120, "emailInvalid").nullable());

export const passwordField = z
  .string({ error: "passwordRequired" })
  .min(8, "passwordShort")
  .max(72, "passwordLong"); // bcrypt limit

export const fullName = z
  .string({ error: "nameRequired" })
  .trim()
  .min(2, "nameRequired")
  .max(80, "nameLong");

function dateOfBirthOk(v: string) {
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return false;
  const age = (Date.now() - d.getTime()) / (365.25 * 864e5);
  return age >= 4 && age <= 100;
}

export const dateOfBirth = z
  .string({ error: "dobRequired" })
  .min(1, "dobRequired")
  .refine((v) => {
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return false;
    const age = (Date.now() - d.getTime()) / (365.25 * 864e5);
    return age >= 4 && age <= 100;
  }, "dobInvalid");

const gender = z.enum(["MALE", "FEMALE"]).optional().or(z.literal("").transform(() => undefined));

export const registerSchema = z
  .object({
    fullName,
    phone,
    email: optionalEmail,
    password: passwordField,
    confirmPassword: z.string({ error: "confirmRequired" }).min(1, "confirmRequired"),
    dateOfBirth,
    gender,
    region: z.enum(REGIONS, { error: "regionInvalid" }).default("jizzakh"),
    district: z.string().trim().min(2, "districtRequired").max(60, "districtRequired").default("Baxmal"),
    guardianPhone: optionalPhone,
    locale: z.enum(["en", "uz", "ru"]).default("en"),
  })
  .refine((v) => v.password === v.confirmPassword, { path: ["confirmPassword"], message: "passwordMismatch" });
export type RegisterInput = z.input<typeof registerSchema>;

/** Login identifier is a phone number or an email. */
export const loginSchema = z.object({
  identifier: z
    .string({ error: "identifierRequired" })
    .trim()
    .min(1, "identifierRequired")
    .max(120, "identifierInvalid")
    .transform((v, ctx) => {
      if (v.includes("@")) {
        const e = z.string().email().safeParse(v.toLowerCase());
        if (!e.success) ctx.addIssue({ code: "custom", message: "identifierInvalid" });
        return { kind: "email" as const, value: v.toLowerCase() };
      }
      const n = normalizeUzPhone(v);
      if (!n) ctx.addIssue({ code: "custom", message: "identifierInvalid" });
      return { kind: "phone" as const, value: n ?? "" };
    }),
  password: z.string({ error: "passwordRequired" }).min(1, "passwordRequired").max(72),
  remember: z.boolean().default(false),
});

export const profileSchema = z.object({
  fullName,
  bio: z.string().trim().max(300, "bioLong").optional().transform((v) => v || null),
  phone,
  email: optionalEmail,
  // optional here: staff accounts have no date of birth. Students are checked in the form and the action.
  dateOfBirth: z.string().optional().refine((v) => !v || dateOfBirthOk(v), "dobInvalid"),
  gender,
  region: z.enum(REGIONS, { error: "regionInvalid" }),
  district: z.string().trim().min(2, "districtRequired").max(60, "districtRequired"),
  address: z.string().trim().max(160, "addressLong").optional().transform((v) => v || null),
  guardianPhone: optionalPhone,
  interests: z.array(z.string().trim().min(1).max(30)).max(10, "interestsMany").default([]),
  preferredLocale: z.enum(["en", "uz", "ru"]),
  preferredTheme: z.enum(["light", "dark"]),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "passwordRequired").max(72),
    newPassword: passwordField,
    confirmPassword: z.string().min(1, "confirmRequired"),
  })
  .refine((v) => v.newPassword === v.confirmPassword, { path: ["confirmPassword"], message: "passwordMismatch" })
  .refine((v) => v.newPassword !== v.currentPassword, { path: ["newPassword"], message: "passwordSame" });

/** Flatten a ZodError into { field: messageKey }. */
export function fieldErrors(err: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of err.issues) {
    const k = i.path.join(".") || "form";
    if (!out[k]) out[k] = i.message;
  }
  return out;
}

export function isMinor(dob: string | Date | null | undefined): boolean {
  if (!dob) return false;
  const d = typeof dob === "string" ? new Date(dob) : dob;
  if (Number.isNaN(d.getTime())) return false;
  return (Date.now() - d.getTime()) / (365.25 * 864e5) < 18;
}
