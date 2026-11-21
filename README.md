# Learning center platform

Next.js 15 (App Router) · TypeScript strict · Tailwind 3 · Framer Motion · next-intl (en default, uz, ru) · next-themes · Auth.js v5 (credentials, JWT) · Prisma (SQLite dev, PostgreSQL-compatible) · Zod · sharp · Vitest.

## Run

```bash
pnpm install
cp .env.example .env          # then set AUTH_SECRET: openssl rand -base64 33
npx prisma migrate deploy     # creates prisma/dev.db
pnpm dev                      # http://localhost:3000  (/ redirects to /en)
```

## Create the first admin

Teachers and admins are never created by the public sign-up form. Put the credentials in `.env`
(never commit them), then run the script:

```bash
# .env
SEED_ADMIN_PHONE="+998 90 123 45 67"
SEED_ADMIN_PASSWORD="choose-a-strong-password"
SEED_ADMIN_NAME="Center Admin"   # optional

pnpm create-admin
```

The script creates the admin (or promotes and resets the password of an existing account with that phone).
It never prints the password. Log in at `/en/login` with the phone number; admins land on `/admin`.

## Demo data (optional)

For trying the platform with fake teachers, groups and students (all use e-mails ending in `@demo.invalid`):

```bash
# .env
DEMO_SEED_PASSWORD="choose-a-demo-password"

pnpm db:seed:demo              # creates 4 teachers, 8 groups, 60 students (skips if already present)
pnpm db:seed:demo -- --reset   # removes the demo data first, then recreates it
```

The demo seed refuses to run when `NODE_ENV=production`. The normal seed (`prisma db seed`, which runs `pnpm create-admin`) never creates fake people.

## Roles (Step 3)

- **Admin**: everything, including teachers, any group, schedule conflicts override (recorded in the audit log).
- **Teacher**: creates groups (always owned by them), manages their own groups and students in them, sees only students of their own groups.
- **Student**: read-only view of their own group, teachers and schedule.
- New teachers and students created by staff get a one-time temporary password and must choose their own at first login.
- Times are stored in UTC; the center timezone is Asia/Tashkent (UTC+5, no DST), configured in `src/config/brand.ts`. `weekday` is 0 = Sunday ... 6 = Saturday.

## Environment variables

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | Prisma connection string (`file:./dev.db` for SQLite) |
| `AUTH_SECRET` | Signs session tokens. Required. |
| `AUTH_TRUST_HOST` | `true` behind a proxy / on localhost |
| `SEED_ADMIN_PHONE`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_NAME` | Used only by `pnpm create-admin` |
| `DEMO_SEED_PASSWORD` | Password for demo accounts, used only by `pnpm db:seed:demo` |
| `STORAGE_DIR` | Where uploaded avatars and covers are stored (default `./storage`, git-ignored) |
| `DEV_ROLE_SWITCHER` | Reserved. No role switcher exists in the codebase. |

## Scripts

`pnpm dev` · `pnpm build` · `pnpm lint` · `pnpm typecheck` · `pnpm test` · `pnpm create-admin` · `pnpm db:seed:demo`

End-to-end checks (Playwright; need a running server, an admin, and for Step 3 the demo data):

```bash
E2E_ADMIN_PHONE="+998 90 123 45 67" E2E_ADMIN_PASSWORD="..." SHOTS=./e2e-shots node scripts/e2e-verify.cjs           # Step 2: register, survey, profile, uploads
E2E_ADMIN_PHONE=... E2E_ADMIN_PASSWORD=... node scripts/e2e-step3.cjs   # Step 3: teachers, groups, conflicts, roles
LOCALES=en DEMO_SEED_PASSWORD=... E2E_ADMIN_PHONE=... E2E_ADMIN_PASSWORD=... node scripts/e2e-step3-matrix.cjs  # widths x themes screenshots
```

## Structure notes

- Brand (name, tagline, domain, contacts): `src/config/brand.ts`; translations use `{{brand}}` tokens.
- Design tokens (light/dark CSS variables): `src/app/globals.css`. Heading font: Rubik (Latin + Cyrillic); body: Nunito.
- Access rules: `src/lib/access.ts` (pure, unit-tested) used by `src/middleware.ts`; pages also check on the server via `src/lib/session.ts`.
- Uploads: `src/lib/storage.ts` is the storage abstraction (local disk now, swap for S3 later); files are served by the authorized route `/api/files/*`.
- Roadmap: Steps 1 (foundation), 2 (auth/onboarding/profile) and 3 (teachers, students, groups, schedules) are done; Step 4 (QR attendance) is next.
- Design references were expected in `docs/design-refs/` but are not in the repository yet.
