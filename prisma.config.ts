import path from "node:path";
import { defineConfig } from "prisma/config";

// With a prisma.config.ts Prisma no longer reads .env by itself: load it here (Node 20.12+, no extra dependency).
try { process.loadEnvFile(path.join(__dirname, ".env")); } catch { /* no .env yet: DATABASE_URL may come from the environment */ }

export default defineConfig({
  schema: path.join("prisma", "schema.prisma"),
  migrations: {
    path: path.join("prisma", "migrations"),
    // `prisma db seed` creates the first admin from SEED_ADMIN_* (never fake people; demo data is `pnpm db:seed:demo`)
    seed: "tsx --env-file=.env scripts/create-admin.ts",
  },
});
