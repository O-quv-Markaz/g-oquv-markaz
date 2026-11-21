/* Creates (or promotes) the first admin from env. Run: pnpm create-admin */
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { normalizeUzPhone } from "../src/lib/phone";
import { normalizeSearch } from "../src/lib/search";

async function main() {
  const phone = normalizeUzPhone(process.env.SEED_ADMIN_PHONE ?? "");
  const password = process.env.SEED_ADMIN_PASSWORD ?? "";
  const name = process.env.SEED_ADMIN_NAME?.trim() || "Center Admin";
  if (!phone) throw new Error("SEED_ADMIN_PHONE is missing or not a valid Uzbek number (+998 XX XXX XX XX).");
  if (password.length < 8) throw new Error("SEED_ADMIN_PASSWORD is missing or shorter than 8 characters.");

  const db = new PrismaClient();
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const existing = await db.user.findUnique({ where: { phone } });
    if (existing) {
      await db.user.update({ where: { id: existing.id }, data: { role: "ADMIN", passwordHash, onboardingCompletedAt: existing.onboardingCompletedAt ?? new Date() } });
      console.log(`Updated existing user ${phone} to ADMIN and reset the password.`);
    } else {
      await db.user.create({ data: { role: "ADMIN", fullName: name, nameSearch: normalizeSearch(name), phone, passwordHash, onboardingCompletedAt: new Date() } });
      console.log(`Created admin ${phone}.`); // password is never printed
    }
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
