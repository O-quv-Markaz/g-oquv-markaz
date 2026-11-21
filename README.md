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

## Environment variables

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | Prisma connection string (`file:./dev.db` for SQLite) |
| `AUTH_SECRET` | Signs session tokens. Required. |
| `AUTH_TRUST_HOST` | `true` behind a proxy / on localhost |
| `SEED_ADMIN_PHONE`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_NAME` | Used only by `pnpm create-admin` |
| `STORAGE_DIR` | Where uploaded avatars and covers are stored (default `./storage`, git-ignored) |
| `DEV_ROLE_SWITCHER` | Reserved. No role switcher exists in the codebase. |

## Scripts

`pnpm dev` · `pnpm build` · `pnpm lint` · `pnpm typecheck` · `pnpm test` · `pnpm create-admin`

End-to-end check (Playwright, needs the dev server and an admin):

```bash
E2E_ADMIN_PHONE="+998 90 123 45 67" E2E_ADMIN_PASSWORD="..." SHOTS=./e2e-shots node scripts/e2e-verify.cjs
```

## Structure notes

- Brand (name, tagline, domain, contacts): `src/config/brand.ts`; translations use `{{brand}}` tokens.
- Design tokens (light/dark CSS variables): `src/app/globals.css`. Heading font: Rubik (Latin + Cyrillic); body: Nunito.
- Access rules: `src/lib/access.ts` (pure, unit-tested) used by `src/middleware.ts`; pages also check on the server via `src/lib/session.ts`.
- Uploads: `src/lib/storage.ts` is the storage abstraction (local disk now, swap for S3 later); files are served by the authorized route `/api/files/*`.
- Roadmap: Step 1 foundation and Step 2 auth/onboarding/profile are done; Step 3 admin management is next.
- Design references were expected in `docs/design-refs/` but are not in the repository yet.
