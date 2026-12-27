# Learning center platform

Next.js 15 (App Router) · TypeScript strict · Tailwind 3 · Framer Motion · next-intl (uz default, ru, en) · next-themes · Auth.js v5 (credentials, JWT) · Prisma · **PostgreSQL** · Zod · sharp · Vitest.

## Quick start (Windows PowerShell)

Use the **`main`** branch. GitHub's "Download ZIP" of a `claude/...` branch can contain old code (and old bugs); either
`git clone https://github.com/Shodlikabdumajidov/g-oquv-markaz.git` or download the ZIP from the `main` branch page.

Needs **Node 22 or newer** and **pnpm** (see Troubleshooting if `pnpm` is not recognized). Open PowerShell **inside the project folder**, the one
that contains `package.json` (check with `dir package.json`):

```powershell
# 1. install (dependency build scripts are already allowed in pnpm-workspace.yaml: no `pnpm approve-builds` needed)
pnpm install

# 2. create .env from the template
Copy-Item .env.example .env
pnpm gen:secrets --write        # fills AUTH_SECRET, QR_SECRET and CRON_SECRET with random values (only where empty)
notepad .env                    # set SEED_ADMIN_PHONE and SEED_ADMIN_PASSWORD (your admin login); DEMO_SEED_PASSWORD is optional

# 3. start PostgreSQL (Docker, see "Database" below; no Docker: install PostgreSQL and edit DATABASE_URL), then create the tables
pnpm db:up
pnpm db:migrate

# 4. create the first admin from SEED_ADMIN_* in .env (the password is never printed)
pnpm create-admin

# 5. start
pnpm dev                        # http://localhost:3000  (/ redirects to /uz), log in with the admin phone
```

**After `git pull`: `pnpm update:local`, then `pnpm dev`.** `pnpm update:local` runs `pnpm install`, `prisma generate` and `prisma migrate deploy` in that order, so the database and the generated Prisma Client always match the new `prisma/schema.prisma`.
(`pnpm dev`, `pnpm build` and `pnpm db:migrate` also run `prisma generate` first.)

Optional demo teachers, groups and students: set `DEMO_SEED_PASSWORD` in `.env`, then `pnpm db:seed:demo`.

No PowerShell? The same commands work in cmd, bash and zsh (`cp .env.example .env` instead of `Copy-Item`, `nano`/any editor instead of `notepad`).
`pnpm gen:secrets` (without `--write`) just prints three `NAME="value"` lines if you prefer to paste them yourself.

`.env` is plain `NAME="value"` lines, one per line, saved as UTF-8. `.gitattributes` keeps every text file LF on all systems, so a Windows
checkout does not fill the diff with line-ending changes.

### Troubleshooting

| Problem | Fix |
| --- | --- |
| `ERR_PNPM_IGNORED_BUILDS` (lists `@prisma/client`, `esbuild`, `prisma`, `@swc/core`, `@parcel/watcher`...) | pnpm 11/12 blocks dependency build scripts until they are allowed. This repo allows them in `pnpm-workspace.yaml` (`allowBuilds`, plus `onlyBuiltDependencies` for pnpm 10), so on current code `pnpm install` just works. If you still see it you have **old code**: `git pull origin main` (or download `main` again) and run `pnpm install` once more. Emergency manual fix: `pnpm approve-builds`, select all, confirm, then `pnpm install`. |
| `PrismaClientValidationError` (for example in `getCurrentUser`) or "Unknown field / argument" right after a `git pull` | The generated Prisma Client is older than `prisma/schema.prisma` (`pnpm install` does not regenerate it when nothing changed). Stop the dev server, run `pnpm update:local`, then `pnpm dev`. On Windows, if `prisma generate` says a file is locked, a dev server is still running: stop it first (see the next row). |
| Port 3000 is already in use | An old dev server is still running. Find it: `Get-NetTCPConnection -LocalPort 3000 \| Select-Object OwningProcess`, stop it: `Stop-Process -Id <that number> -Force`. Or stop every Node process: `Get-Process node \| Stop-Process -Force`. Or use another port: `pnpm dev --port 3001` (then use `http://localhost:3001`; set `APP_URL` in `.env` if you print QR codes). |
| `pnpm` is not recognized as a command | Install Node 22+ from nodejs.org (tick "add to PATH"), **close and reopen PowerShell**, then `corepack enable` (run PowerShell as administrator once) or `npm install -g pnpm`. Check with `pnpm --version`. |
| `ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL` / "command not found" (for `next`, `prisma`, `tsx`...) | You ran the command in the wrong folder (a parent folder, or an old extracted ZIP), or `pnpm install` did not finish there. `cd` into the folder that contains `package.json` and `pnpm-workspace.yaml` of the **current** code, run `pnpm install`, then the command again. |
| `Unsupported engine ... wanted node >= 24` warning for `@zxing/library` | Only a warning; the QR scanner works on Node 22. |
| "You cannot have two parallel pages that resolve to the same path" | A stale file from an older version is in `src/app`. `pnpm check:routes` names it; delete the one outside the route group, then `pnpm clean` and `pnpm dev`. |
| Page looks broken after switching branches | `pnpm clean` (removes `.next`), then `pnpm dev`. |
| `pnpm create-admin` says the variables are missing | Fill `SEED_ADMIN_PHONE` and `SEED_ADMIN_PASSWORD` in `.env` first and save the file. |

**macOS / Linux** quick start: `pnpm install`, `cp .env.example .env && pnpm gen:secrets --write`, edit `.env`, `pnpm db:up`, `pnpm db:migrate`, `pnpm create-admin`, `pnpm dev`.

### Dev server

`pnpm dev` uses **Turbopack** (about 2x faster cold start than webpack here, see below). If Turbopack ever misbehaves use the webpack fallback:

```powershell
pnpm dev:webpack
```

Every dev / build / lint command first runs `node scripts/check-routes.cjs`, so a duplicate route is reported with the two file names
before Next.js can crash. If you see *"You cannot have two parallel pages that resolve to the same path"*:

```powershell
pnpm check:routes          # names the clashing files, e.g. [locale]\(student)\dashboard\page.tsx and [locale]\dashboard\page.tsx
# delete the redundant file (keep the one inside the route group), then:
pnpm clean                 # removes .next and the TypeScript cache
pnpm dev
```

| Check | Command |
| --- | --- |
| Route conflicts (also part of `dev`, `build`, `lint`) | `pnpm check:routes` |
| Every route x 3 locales x 4 roles, reports any 500 | `pnpm smoke` (server running, demo data seeded) |
| Dev compile times (first request of each route) | `pnpm measure:dev` on a fresh `pnpm clean` |
| Remove `.next` + TypeScript cache (Windows safe) | `pnpm clean` |

Dev compile time, first request of 8 main routes on an empty `.next` (`pnpm measure:dev`, this sandbox): webpack before the optimisations
84.7 s, webpack after lazy-loading Recharts / the image cropper / confetti and `optimizePackageImports` 72.4 s, **Turbopack 45.6 s**.

`e2e-verify.cjs` deliberately trips the login rate limiter; restart the server before running it a second time.

## Language (default: Uzbek)

The default locale is **`uz`**. `/` redirects to `/uz`; a saved choice (cookie `NEXT_LOCALE`, or the profile setting) wins over the default on the first visit. `/ru` and `/en` keep working, so old `/en/...` links and printed QR codes are not broken. The switcher order is Oʻzbekcha, Русский, English. Browser `Accept-Language` is never used. The default is defined once in `src/i18n/routing.ts`; fallbacks for unknown languages (notifications, exports, sign-out redirect, profile default) follow it. All three message files (`messages/uz|ru|en.json`) have the same keys (2,950 each, checked).

## Database (PostgreSQL, Step 2B)

The only supported database is **PostgreSQL 14+** (development and production). SQLite was used until Step C1; no live data existed, so nothing was migrated.

**Local development with Docker** (`docker-compose.yml`, Postgres 16, data in the named volume `ziyora_pgdata`):

```bash
pnpm db:up          # starts it; creates ziyora_dev and ziyora_test the first time
pnpm db:migrate     # applies prisma/migrations
pnpm db:down        # stops it (data stays); `docker compose down -v` also deletes the data
```

`.env.example` already contains the matching `DATABASE_URL` and `TEST_DATABASE_URL` (user `ziyora`, password `ziyora_dev`: local development only).

**Without Docker:** install PostgreSQL from postgresql.org (or `apt install postgresql`, `brew install postgresql@16`), then create the databases and put your own credentials into `.env`:

```bash
psql -U postgres -c "CREATE ROLE ziyora LOGIN PASSWORD 'choose-a-password' CREATEDB"
psql -U postgres -c "CREATE DATABASE ziyora_dev OWNER ziyora"
psql -U postgres -c "CREATE DATABASE ziyora_test OWNER ziyora"      # only for pnpm test
```

**Production:** any managed Postgres (Neon, Supabase, Railway, a VPS ...). Put its URL in `DATABASE_URL` (add `sslmode=require` when the provider asks for it), run `pnpm db:migrate` on deploy (`prisma migrate deploy`: it only applies, never resets), then `pnpm create-admin`. Back the database up (`pg_dump`) before every deploy that contains a migration.

**Migrations.** SQLite migrations do not run on PostgreSQL, so the 13 old ones were moved unchanged to `prisma/migrations-sqlite-archive/` (kept for history, ignored by Prisma) and replaced by ONE baseline, `prisma/migrations/20261227000000_baseline_postgres`, generated from the current schema (`prisma migrate diff --from-empty --to-schema-datamodel`) plus the one data migration of the old history (default expense categories). Verified: applying it to an empty database and diffing against `schema.prisma` shows no difference. Create new migrations as usual: edit the schema, then `pnpm exec prisma migrate dev --name what_changed`. Already have an old SQLite `dev.db` with data you want? It cannot be reused as is: export what you need first (the admin can export students, payments and attendance to Excel) and re-import, or ask for a one-off copy script.

**Money columns are `Int` (INT4, max 2,147,483,647 UZS).** Every money input is capped at 2,000,000,000 by its Zod schema (payments, fees, expenses, payroll); do not raise a cap without moving the column to `BigInt`.

**Differences from SQLite that the code now accounts for:** a unique violation aborts the surrounding transaction (duplicate-safe inserts use `createMany({ skipDuplicates })`); `contains` is case-sensitive (free-text search on raw columns uses `mode: "insensitive"`); transactions run truly in parallel (receipt numbers are allocated under a transaction-scoped advisory lock, `pg_advisory_xact_lock`, which is the only raw SQL in `src`).

### Tests

```bash
pnpm lint && pnpm typecheck
pnpm test            # unit tests; the 11 database test files run when TEST_DATABASE_URL is set, otherwise they are skipped (a warning says so)
pnpm build
```

`pnpm test` with Postgres running (`pnpm db:up`): 37 files, 514 tests. Each database test file creates its own schema in `ziyora_test` and drops it afterwards, so the real data is never touched. Needs a live Postgres: `pnpm test` (database files), `pnpm db:migrate`, `pnpm create-admin`, `pnpm db:seed:demo`, `pnpm smoke`, the `scripts/e2e-*.cjs` files. Needs no database: `pnpm lint`, `pnpm typecheck`, the unit tests, and `pnpm build` (with any `DATABASE_URL` value).

## Create the first admin

Teachers and admins are never created by the public sign-up form. Put the credentials in `.env`
(never commit them), then run the script:

```ini
# .env
SEED_ADMIN_PHONE="+998 90 123 45 67"
SEED_ADMIN_PASSWORD="choose-a-strong-password"
SEED_ADMIN_NAME="Center Admin"   # optional

pnpm create-admin
```

The script creates the admin (or promotes and resets the password of an existing account with that phone).
It never prints the password. Log in at `/uz/login` with the phone number; admins land on `/admin`.

## Demo data (optional)

For trying the platform with fake teachers, groups and students (all use e-mails ending in `@demo.invalid`):

```ini
# .env
DEMO_SEED_PASSWORD="choose-a-demo-password"
```

```powershell
pnpm db:seed:demo              # creates 4 teachers, 8 groups, 60 students (skips if already present)
pnpm db:seed:demo:reset        # removes the demo data first, then recreates it
```

The demo seed refuses to run when `NODE_ENV=production`. The normal seed (`prisma db seed`, which runs `pnpm create-admin`) never creates fake people.

## Roles (Step 3)

- **Admin**: everything, including teachers, any group, schedule conflicts override (recorded in the audit log).
- **Teacher**: creates groups (always owned by them), manages their own groups and students in them, sees only students of their own groups.
- **Student**: read-only view of their own group, teachers and schedule.
- New teachers and students created by staff get a one-time temporary password and must choose their own at first login.
- Times are stored in UTC; the center timezone is Asia/Tashkent (UTC+5, no DST), configured in `src/config/brand.ts`. `weekday` is 0 = Sunday ... 6 = Saturday.

## QR attendance (Step 4)

One QR for the whole center. Students scan it with their own phone (camera app or the in-app scanner); the server finds the
student from the session and records attendance in the group whose lesson window is open **right now** (server clock,
Asia/Tashkent). The same QR is used for arrival and departure.

- **Windows** (per group, defaults 30 / 20 and 10 / 20 minutes): check-in opens 30 min before the start and closes 20 min after
  (a 10:00 lesson: 09:30 to 10:20, the whole closing minute counts). Check-out opens 10 min before the end and closes 20 min after it.
- **No scan in the check-in window = ABSENT** (created by finalization). Late but inside the window = PRESENT with `lateMinutes`.
- **Check-out policy** per group: `REQUIRED` (PRESENT without a check-out becomes ABSENT) or `FLAG_ONLY` (stays PRESENT, flagged).
- **Manual override** (teacher for own groups, admin): PRESENT / ABSENT / EXCUSED with a mandatory reason, logged. Cancelled lessons have no windows and no absences.
- **QR modes** (admin, Settings): STATIC (fixed code; "Regenerate" invalidates every printed copy) or ROTATING (new code every N seconds, the last 3 are accepted).
- **Location check** (admin, Settings): OFF, FLAG (accept but ask the teacher to confirm scans away from the center) or ENFORCE (reject them).
  Only the computed distance and a status are stored, never coordinates. Without a configured center it behaves as OFF.
- **Finalization** is idempotent and runs lazily when attendance is viewed, plus an external scheduler can call the protected endpoint:

```bash
# every 5 minutes, e.g. from cron or a hosted scheduler (Windows: use curl.exe, plain `curl` is a PowerShell alias)
curl -fsS -H "x-cron-secret: $CRON_SECRET" "https://your-domain/api/cron/finalize?days=3"
```
```powershell
curl.exe -fsS -H "x-cron-secret: $env:CRON_SECRET" "https://your-domain/api/cron/finalize?days=3"
```

### Testing on a phone (camera and GPS need HTTPS)

```bash
pnpm dev:https                      # https://localhost:3000, also reachable at https://<your-LAN-IP>:3000
```

Next generates a local certificate (git-ignored `certificates/`). On the phone open the LAN address and accept the certificate warning,
or install the mkcert root CA (`mkcert -CAROOT`) for a clean padlock. A tunnel works too (`cloudflared tunnel --url http://localhost:3000`
or ngrok); set `APP_URL` to the public https address so the printed QR contains it. Open the QR page on the computer, scan with the phone.

### Simulating time (dev only)

`APP_FAKE_NOW="2026-11-23T09:31:00+05:00"` in `.env` freezes the server clock. The ready-made script does it without editing `.env`
(works in PowerShell, cmd, bash thanks to `cross-env`):

```powershell
pnpm dev:fake-clock
```

While the dev server runs you can also change the clock live (`{"iso":null}` resets it):

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/dev/now -ContentType 'application/json' -Body '{"iso":"2026-11-23T10:12:00+05:00"}'
```
```bash
curl -X POST localhost:3000/api/dev/now -d '{"iso":"2026-11-23T10:12:00+05:00"}' -H 'content-type: application/json'
```

Both are ignored when `NODE_ENV=production`; the route does not exist there.

## Environment variables

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string (`postgresql://USER:PASSWORD@HOST:5432/DB?schema=public`) |
| `TEST_DATABASE_URL` | Only for `pnpm test`: a Postgres database where the tests create and drop throw-away schemas. Empty = database tests are skipped |
| `AUTH_SECRET` | Signs session tokens. Required. |
| `AUTH_TRUST_HOST` | `true` behind a proxy / on localhost |
| `SEED_ADMIN_PHONE`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_NAME` | Used only by `pnpm create-admin` |
| `DEMO_SEED_PASSWORD` | Password for demo accounts, used only by `pnpm db:seed:demo` |
| `QR_SECRET` | Signs the center QR tokens (HMAC-SHA256). Required, at least 16 characters |
| `CRON_SECRET` | Protects `/api/cron/finalize` (header `x-cron-secret`) |
| `APP_URL` | Public base URL used inside the QR link (defaults to the request origin) |
| `APP_FAKE_NOW` | Dev only: freeze the server clock |
| `STORAGE_DIR` | Where uploaded avatars and covers are stored (default `./storage`, git-ignored) |
| `DEV_ROLE_SWITCHER` | Reserved. No role switcher exists in the codebase. |

## Scripts

`pnpm dev` (Turbopack) · `pnpm dev:webpack` · `pnpm dev:https` · `pnpm dev:fake-clock` · `pnpm build` · `pnpm start` · `pnpm lint` ·
`pnpm typecheck` · `pnpm test` · `pnpm check:routes` · `pnpm smoke` · `pnpm clean` · `pnpm gen:secrets` · `pnpm db:migrate` (generate + migrate) · `pnpm update:local` (install, generate, migrate; run it after every `git pull`) · `pnpm create-admin` · `pnpm xp:backfill` · `pnpm db:seed:demo` · `pnpm db:seed:demo:reset`

All scripts are cross-platform: Node scripts use `path.join` and `os.tmpdir()`, environment variables go through `cross-env`, nothing needs bash.

End-to-end checks (Playwright; need a running server, an admin, and for Step 3 the demo data). Set the variables in the same PowerShell
window first (they last until you close it):

```powershell
$env:E2E_ADMIN_PHONE = "+998 90 123 45 67"; $env:E2E_ADMIN_PASSWORD = "..."; $env:DEMO_SEED_PASSWORD = "..."
node scripts/e2e-verify.cjs          # Step 2: register, survey, profile, uploads
node scripts/e2e-step3.cjs           # Step 3: teachers, groups, conflicts, roles
node scripts/e2e-step4.cjs           # Step 4 (DEV server only: it drives the fake clock; wipes attendance data)
pnpm smoke                           # every route x locale x role
```
macOS / Linux: `E2E_ADMIN_PHONE=... E2E_ADMIN_PASSWORD=... node scripts/e2e-step3.cjs`. Screenshots go to `SHOTS` (default `.\e2e-shots`).

## Structure notes

- Brand (name, tagline, domain, contacts): `src/config/brand.ts`; translations use `{{brand}}` tokens.
- Design tokens (light/dark CSS variables): `src/app/globals.css`. Heading font: Rubik (Latin + Cyrillic); body: Nunito.
- Access rules: `src/lib/access.ts` (pure, unit-tested) used by `src/middleware.ts`; pages also check on the server via `src/lib/session.ts`.
- Uploads: `src/lib/storage.ts` is the storage abstraction (local disk now, swap for S3 later); files are served by the authorized route `/api/files/*`.
- Roadmap: Steps 1 (foundation), 2 (auth/onboarding/profile), 3 (teachers, students, groups, schedules) and 4 (QR attendance) are done; Step 5 (payments and debtors) is next.
- Design references were expected in `docs/design-refs/` but are not in the repository yet.

## Step 5: layout and UI checks

The landing page and the student/admin shells are app shells: the window never scrolls, one inner container does
(`[data-scroll-root]`). Anything that observes scrolling uses that container as its root (`useScrollRoot()`), and
`scrollMainToTop()` / `lockScroll()` in `src/lib/scroll.ts` replace `window.scrollTo` / body locking. Native scrollbars are
hidden site-wide; horizontally scrollable areas use `<ScrollFade>` for edge hints.

```bash
node scripts/e2e-step5-landing.cjs      # landing: full-bleed, sidebar, scroll-spy, 5 widths x 2 themes (BASE, OUT optional)
node scripts/e2e-step5-onboarding.cjs   # onboarding finish screen at 12 widths
E2E_ADMIN_PHONE=... E2E_ADMIN_PASSWORD=... DEMO_SEED_PASSWORD=... node scripts/e2e-step5-shells.cjs   # needs `pnpm db:seed:demo`
```
`pnpm test` also guards against two pages resolving to the same URL (the "parallel pages" startup error).

## Visual effects (Step 5)

- **Grid background** (`GridCursorBackground`, root layout): a graph-paper layer behind all content; cells around the mouse light up and fade
  out over ~1.8 s. Canvas + `requestAnimationFrame` only while a cell is lit. Off on touch devices and with reduced motion.
  The page gradient lives on `<html>` so the layer (z-index −1) sits above it and below everything else.
- **Hover grow** (`HoverGrow`, root layout): one delegated listener scales buttons, links, tabs and `data-grow` chips/badges/icons ×1.05, short
  headings and cards ×1.02, via the independent CSS `scale` property (never fights other transforms, never shifts layout). Opt out
  with `data-no-grow`; opt in with `data-grow` (or `data-grow="card"`). Never on inputs, table rows, paragraphs or disabled things.
- **Hero headline** (`AnimatedHeadline`): plain text is server-rendered; after mount it is split into words and re-animates every 4 s
  (3D rise + blur + gradient shimmer). Pauses when the tab is hidden or the headline is off screen; `aria-label` keeps the full text.
- `node scripts/e2e-step5-effects.cjs` checks all three (needs a running server).

## Payments and debtors (Step 5)

- **Money** is whole UZS (`formatMoney(450000,"uz")` → `450 000 soʻm`, `UZS`, `сум`). Dates are Asia/Tashkent calendar days; every function takes `now`
  (so `APP_FAKE_NOW` works). Rules live in `src/lib/billing-core.ts` (pure, unit-tested), database operations in `src/lib/billing-db.ts`.
- **Invoices**: one per enrollment per monthly period, generated from `joinedAt`, due on the first day of the period (payment in advance),
  amount = fee **snapshot** (`Enrollment.monthlyFeeOverride`, else `Group.monthlyFee`). `Enrollment.billingDay` (1-28, empty = joining day)
  shapes periods generated afterwards; a period is never shorter than 20 days. Generation stops when the student leaves / the group is archived
  or ends; unpaid invoices that start after that are removed.
- **Statuses** (derived): `PAID`, `OVERDUE` (owed and today > due + `graceDays`), `PARTIAL`, `DUE_SOON` (due within `dueSoonDays`), `UNPAID`.
  `graceDays` (3) and `dueSoonDays` (5) are on Admin → Settings → Billing.
- **Payments**: methods `CASH | CARD | BANK_TRANSFER | OTHER`, not in the future, sequential `receiptNo`, partial and multi-month payments allowed.
  Allocation is oldest unpaid invoice first and is **recomputed** from the active payments; what no invoice can take is credit and is applied
  automatically when later invoices appear. Voiding (admin, reason) keeps the payment with status `VOID`; adjusting an invoice (admin, reason)
  keeps `originalAmount`. Every money action writes an `AuditLog` row; each runs in one transaction and `idempotencyKey` makes a retry return the same receipt.
- **Overdue never blocks anything**: no attendance, QR or student feature reads billing.
- **Generation**: lazy (`ensureInvoices` when billing data is read) and via the protected, idempotent endpoint:

```bash
curl -X POST -H "x-cron-secret: $CRON_SECRET" https://your-site/api/cron/billing   # run daily
```
- **Screens**: Admin/Teacher → *Payments* (transactions with filters, totals, record / void), *Debtors* (Overdue / Due soon / Paid this month / All, group filter,
  tap-to-call, quick record), student → *Payments* tab (balance, credit, invoices, history, adjust), group → *Payments* tab (`18 / 22 paid`, expected vs collected),
  dashboards (real numbers + 6-month chart, lazy loaded), Settings → Billing (`graceDays`, `dueSoonDays`, `teachersCanRecordPayments`). Student: *My payments*, a dashboard card and a polite banner.
- **Who can do what**: admin everything (center totals, void, adjust, settings); a teacher sees payment status and (while `teachersCanRecordPayments` is on) records payments **only for students of their own groups**,
  sees only their groups' totals, never voids or adjusts; a student reads only their own. Checked in every action, route and page loader (`src/lib/permissions.ts`).
- **Stored columns**: `Invoice.paidAmount` and base `status` (PAID / PARTIAL / UNPAID) are kept in sync by `reallocate()` so debtor queries stay cheap; `DUE_SOON` / `OVERDUE` are derived from dates. `Payment.status` is `ACTIVE` or `VOIDED`.
- **Not built (marked TEZ KUNDA)**: online payments (Click, Payme, Uzum), receipt PDF/printing, Excel/CSV export, discounts and refunds, expenses / salaries / profit reports, freezing a student's billing, SMS and Telegram reminders.
- **Tests**: `pnpm test` builds a throw-away PostgreSQL schema from the migrations for the money tests (needs `TEST_DATABASE_URL`); `node scripts/e2e-step5-payments.cjs` drives the whole flow in a browser (dev server: it uses the fake clock and its own fixtures).

## Learning area and materials library (Step 6)

- **Staff** (Admin / Teacher): *Materials* (upload PDF, Word, PowerPoint, Excel, MP3 / M4A / WAV / OGG, JPG / PNG / WebP, or add a YouTube / Vimeo / web link; cover, "students may download" switch,
  status, visibility, groups) and *Courses* (units and lessons with drag-and-drop or up / down reordering, duplicate, publish; a lesson is built from blocks: Markdown text, key points, video link, audio,
  attachments from the library, vocabulary table with paste). Group → *Learning* tab shows students x units progress; Settings → *Learning* sets upload limits and allowed file types.
- **Students**: *Learn* (courses of their ACTIVE groups, lessons, "Mark as complete"), *Library* (search, filters, PDF viewer, audio player, image / video / link pages) and *Progress*. The dashboard's
  "Continue learning", daily-goal ring and streak use real data.
- **Who sees what**: a student sees PUBLISHED content that is visible to ALL or assigned to one of their ACTIVE groups (leaving a group removes access at once); a file linked from a published lesson the student may see
  is openable too; a teacher edits only their own content and assigns only to their own groups, "all students" is admin only. Payment status never matters. The rules live in `src/lib/content-access.ts` and `src/lib/permissions.ts`.
- **Files**: `POST /api/materials/upload` streams the raw body to disk (no full-file buffering), checks the REAL type from the first bytes (magic bytes), enforces the size limit while streaming, removes partial files on failure
  and stores under `m/<userId>/<random>.<ext>` (images are re-encoded to WebP). Files are read only through `GET /api/materials/<id>/file`, which authorizes every request, supports HTTP Range and never reveals the storage path;
  "no download" material is inline only. Videos are YouTube (no-cookie) and Vimeo embeds only; a CSP header limits frames to those hosts.
- **Study time**: a heartbeat every 30 s while a lesson / material page is open, the tab is visible and the student is active; the server measures the gap itself, caps one beat and the day (6 h). A day counts for the streak with
  5 minutes of study or one completed lesson (`STREAK_RULE` in `src/lib/learn-core.ts`).
- Not built (TEZ KUNDA): homework with grading, favorites, bulk upload, direct video upload, per-student view history, lesson comments, practice with the vocabulary, XP and levels.
- Tests: `pnpm test` (rules, visibility on a throw-away database), `node scripts/e2e-step6-learning.cjs` (the whole flow on a production build: `pnpm build && pnpm start`).

## XP, leaderboard, notifications and Practice (Step 7A)

**XP.** Every number lives in `src/lib/xp-core.ts`: lesson completed +20 (once per lesson), daily goal reached +10 (once per day, the moment
studied minutes first reach the survey goal), PRESENT attendance +5 (QR or manual, once per lesson occurrence; ABSENT, EXCUSED and
finalization never give XP), flashcard "Knew it" +1 per card (cap 40 a day), a drill session with 10+ questions and 70%+ accuracy +10
(cap 30 a day). The level is `floor(sqrt(totalXp / 50)) + 1` (one function, with "XP to next level"). XP is given on the server only, through
`awardXp()` in `src/lib/xp.ts`: idempotent through a unique `dedupeKey`, daily caps on the Asia/Tashkent day, never negative, and the cached
`UserStats` row and the level-up notification are written in the same transaction. Step 7B plugs in at the marked extension points
(`XpSource`, `XP_AMOUNTS`, `XP_DAILY_CAPS`, notification templates).
`pnpm xp:backfill` gives the XP for lessons already completed and PRESENT attendance already recorded before this step. It can be run any number of times.

**Leaderboard** (`/leaderboard`, staff: `/admin/leaderboard`). This week (Monday 00:00 Tashkent) / month / all time, my group or the whole center.
Ties: the student who reached that XP earlier ranks higher. Only ACTIVE students; in group scope only ACTIVE enrollments. Students see
"First name + last initial", avatar and level; staff see full names. Profile switch "Show me on leaderboards" (default on): hidden students are not listed
for others but still see their own private rank. Teachers see the boards of their own groups, admins everything. Results are cached for 60 s and the cache is cleared whenever XP is awarded or the switch changes.

**Notifications.** `Notification` model, `notify(userId, type, payload)` with EN/UZ/RU templates (`src/lib/notifications-core.ts`), bell with unread badge and
dropdown (polls every 60 s while the tab is visible), full page `/notifications` (staff: `/admin/notifications`). Used now for level-ups. Push / SMS / Telegram are marked "Coming soon".

**Practice** (`/practice`): Flashcards (Leitner boxes 1, 2, 4, 8, 16 days), Vocabulary drills (five modes, questions and answers kept on the server until you answer),
Learning methods, Shadowing tools in the audio player (A-B loop, "Record yourself" with MediaRecorder, max 60 s, kept only in browser memory and never uploaded) and a Focus timer (no XP).
The microphone needs HTTPS or localhost: use `pnpm dev:https` to test it from a phone on the same network.

Test: `pnpm build && pnpm start`, then `node scripts/e2e-step7a-practice.cjs` (creates and removes its own users, no environment variables needed).

## Teacher quizzes and duels (Step 7B)

**Quizzes** (staff sidebar "Quizzes", `/admin/quizzes`). Builder with five question types (single choice, multiple choice, true/false, fill in the blank with several accepted
answers, audio question from the Materials library), points, explanations, "Use in duels" (single choice and true/false only), drag and drop or up/down reordering,
duplicate quiz / question, preview as student, autosaved drafts, unsaved-changes warning, and a publish check that every question has a correct answer.
Assign to groups (teachers: own groups only) with optional open / close times in Asia/Tashkent time; assigning notifies the students. Results per quiz: attempts, average,
pass rate, per-question accuracy (hardest first), per-student answers and "allow one more attempt" (audited). A quiz can be linked to a lesson ("Take the quiz" card).
Question bank, Excel / Word import, AI generation, live rooms, tab-switch detection and results export are marked "Coming soon".

**Taking a quiz** (`/challenges`, tab Tests). The server creates the attempt (random question / option order stored per attempt, deadline stored), the client never receives correct
answers or explanations, answers are autosaved, the deadline and the attempt limit are enforced on the server (a late submit is scored with what was saved, abandoned attempts
expire lazily), and scoring is server-only. XP: +10 and up to +20 more by percent, first attempt of a quiz only (numbers in `src/lib/xp-core.ts`).

**Duels** (`/challenges`, tab Duels). 10 questions, 15 s each, asynchronous, 24 h to accept. One question set is built on the server (vocabulary questions plus quiz questions marked
"Use in duels") and stored with its answers; both players get the same questions in the same option order. Questions are served one at a time, the server times every question
(late = wrong) and only reveals the correct options after BOTH players finished. Winner: higher score, then lower total time, else a draw. XP: win +15, draw +8, loss +5, only for completed duels,
daily cap, and only the first 3 duels per opponent per day count. Limits: 5 open outgoing challenges, one open duel per pair, ACTIVE students only. Admin: Settings -> Learning can switch
duels off or limit them to the same group. Unplayed duels expire after 24 h (lazily, and from `/api/cron/finalize`, which now also reports `expiredDuels`).

Rejecting a location-flagged attendance scan now revokes the +5 XP it earned (the XP event is voided, `UserStats` recomputed; voided events never count).

Test: `pnpm build && pnpm start`, then `node scripts/e2e-step7b-quizzes-duels.cjs` (creates and removes its own users; the server's `.env` needs `CRON_SECRET` for the expiry check).

## Center profile, announcements, holidays, reports and audit log (Step 8A)

**Center profile** (Settings -> Center, admin only). Name, tagline, logo (PNG / JPG / WebP, max 2 MB, resized with sharp, stored as WebP; SVG is refused), phone numbers, e-mail,
address, working hours, Telegram / Instagram / YouTube / Facebook (http(s) links only), map link or coordinates (the attendance center point is the default) and the About text in EN / UZ / RU.
Stored in the `CenterProfile` table; `src/config/brand.ts` is only the fallback for empty fields. `getCenterProfile()` caches for 30 s and is invalidated on save; every change is audited. The name and logo are used by the landing page
(header, footer, About, contact), the login / register / onboarding layouts, the sidebar, page titles (the `{{brand}}` tokens in the translations), the QR poster, receipts and report headers.
Because of this no page is prerendered at build time. Not built (Coming soon): a full landing page editor.

**Announcements** (`/admin/announcements`, students: `/announcements` and a pinned-first card on the dashboard). Audience: all students, selected groups, teachers or everyone (admin); a teacher can post only to their own groups.
Markdown (raw HTML is stripped), pin, schedule, expiry, archive, delete. Publishing creates in-app notifications in batches of 500; scheduled ones are delivered lazily when read and by `/api/cron/finalize`.
Staff see "read by X of Y" from the notification read state. Telegram / SMS, attachments and a public news page are Coming soon.

**Holidays** (Settings -> Holidays, admin only, nothing prefilled). A holiday date behaves exactly like a cancelled lesson: no check-in / check-out windows, no absences in finalization (the holiday is merged into `loadCancelled()`),
with a "Holiday: <name>" label on the timetable, live board, attendance sheet, student schedule and the dashboard next-lesson card. Adding one over past dates shows the number of automatic absences, removes only SYSTEM absences
(QR and MANUAL records stay) and is audited. Deleting a holiday recreates nothing.

**Reports** (`/admin/reports`: attendance, students, finance (admin only), learning; teachers get their own groups only). Presets (this month, last month, this quarter, custom in Asia/Tashkent), group and teacher filters, lazy-loaded Recharts and a table under each chart.
Excel (`exceljs`, streaming writer; real numbers and dates with number formats; sheet names and headers in the UI language) and CSV (UTF-8 with BOM) for every report and for the Students, Payments, Debtors, group attendance sheet and Teachers lists
(`/api/reports/export`, `/api/export/<kind>`): same scope as the screen, 20,000 row limit, phone columns only for the admin, and every export is written to the audit log (who, what, filters, rows). A print layout (`/<locale>/print/report`) and a printable receipt
(`/<locale>/print/receipt/<id>`, A5, with a VOID mark for voided payments) use the browser's "print to PDF". Scheduled report e-mails, a custom report builder and Excel import of students are Coming soon.

**Audit log** (`/admin/audit`, admin only): filters (person, action, type, dates), search, pagination, details drawer, CSV export (audited). `audit()` redacts password / hash / token-like keys before writing.

**Needs attention** card on the admin dashboard (teachers get the subset for their own groups): students overdue on payments, location-flagged scans to review, students without a group, groups over capacity, quizzes closing in 3 days, scheduled announcements.

Test: `pnpm build && pnpm start`, then `node scripts/e2e-step8a-reports-center.cjs` (creates and removes its own users; the server's `.env` needs `CRON_SECRET`).

## Expenses, teacher payroll and profit and loss (Step 8B)

Admin only (a teacher only reads their own **approved / paid** payroll statements; students see nothing). Money is whole soʻm; percentages are stored as basis points (1 % = 100); every month is an Asia/Tashkent calendar month.

- **Expenses** (`/admin/expenses`): filters, totals, lazy by-category chart, receipts (PDF/JPG/PNG/WebP, ≤ 5 MB, type checked from the file's bytes, served only to an admin by `/api/expenses/<id>/attachment`). Entries are never deleted: edit only note, category, payee and receipt; a wrong entry is **voided** with a reason (audited). Categories: `/admin/expenses/categories` (10 defaults cannot be deleted; *Salaries* is filled in by payroll).
- **Payroll** (`/admin/payroll`): pay rules per teacher on the teacher's page (fixed + percent of what their groups collected in the month + per-lesson rate; effective-dated, a change never rewrites old months). *Calculate* creates or refreshes **drafts**; add bonuses/deductions (reason required); *Approve* freezes the numbers and notifies the teacher; *Mark as paid* creates one linked **Salaries** expense; *Void payout* (reason) voids that expense and returns the statement to Approved. A negative total is shown and stored as 0 with a warning. Printable A5 payslip at `/<locale>/print/payslip/<id>`.
- **Teacher**: *My payroll* (`/admin/my-payroll`) and a dashboard card.
- **Accounting summary** (`/admin/accounting`, also linked from Reports → Finance): income − expenses for a month and the last 12 months, previous-month comparison, cash vs non-cash, Excel/CSV export and an A4 print view.
- Exports (`/api/expenses/export`, `/api/payroll/export`, `/api/accounting/export`) are admin only, streamed and audited.
- Not built yet (shown as *Coming soon*): advances/loans, bank payout file, taxes and social contributions, per-group profitability, budgets/forecasts, recurring expenses, cash drawer/handover, multi-currency.
- The landing page is static again; saving the center profile or logo revalidates the `center` cache tag so the new name appears immediately.

Checks: `pnpm test` (payroll rules, bps rounding, status transitions, linked expense creation/voiding, P&L math, permissions), `node scripts/e2e-step8b-accounting.cjs` against `pnpm build && pnpm start`.

## Telegram, phone verification, warnings and settings (Step C1)

**Create the bot:** in Telegram open @BotFather → `/newbot` → copy the token and the username. Put them in `.env`: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` (without `@`), `TELEGRAM_WEBHOOK_SECRET` (`openssl rand -hex 24`), `TELEGRAM_MODE`. With an empty token the built-in **simulator** is used: nothing is sent, messages are logged as *Simulated*.

- **Local development (polling):** `TELEGRAM_MODE=polling` (default) + `pnpm dev`. A worker long-polls `getUpdates` (only in `NODE_ENV=development`); no public URL needed.
- **Production (webhook):** `TELEGRAM_MODE=webhook`, set `APP_URL`, then `pnpm telegram:webhook https://your.domain` (registers `/api/telegram/webhook` with the secret header; `--delete` removes it). Calls without the secret header are rejected.
- **Without a token (simulator):** Settings → *Telegram simulator* (admin, development only) lets you act as a fake Telegram user: `/start <token>`, language, share a phone (also a *forwarded* contact, which must be rejected), type a code.
- **Warnings and the outbox** run lazily (at most once a minute while people use the app) and from `/api/cron/finalize` (`CRON_SECRET`); call that route every few minutes in production. Settings → *Notifications* controls verification mode (OFF / OPTIONAL / REQUIRED), quiet hours (default 21:00–08:00 Asia/Tashkent), absence notices, low-attendance alerts and payment reminders; *Message log* shows everything and can resend failures.
- Other pages: *Payments and prices*, *Users and roles* (admin only, audited), *My notifications* (per user).
- Tests: `pnpm test`; `node scripts/e2e-stepc1-telegram.cjs` against `pnpm dev` (needs the simulator, so not against a production build).

## Homework (Stage 3)

Teachers (own groups) and the admin (any group) give homework; students hand it in; the teacher scores it.

- **Pages:** student `/homework` and `/homework/[id]`; staff `/admin/homework`, `/admin/homework/new`, `/admin/homework/[id]` (+ `/edit`), `/admin/homework/[id]/review/[studentId]`. The student profile and the staff "student" page show the hand-in rate and average score.
- **Life cycle:** a task starts as `DRAFT`, `PUBLISHED` notifies the group (in-app and Telegram) the first time, `CLOSED` stops hand-ins. A student can resend until the work is graded; every version is kept (`SubmissionRevision`, replaced files are only flagged `removedAt`). Work after the deadline is marked late, or refused when the task does not allow late work. "Return for rework" needs a comment and lets the student send again.
- **Scores:** whole number from 0 to the task's maximum, checked on the server. Grading and re-grading are written to the audit log; the student is notified.
- **XP:** on-time graded work gives `10 + round(score / max * 10)` XP once per assignment (late work gives none; a re-grade never pays again). Daily cap 60 XP from homework.
- **Files:** one upload pipeline for the materials library and homework (`src/lib/upload-stream.ts`): streamed to disk, type judged by content, size limits from Settings (students max 20 MB). Homework files are stored as `h/<userId>/<random>.<ext>` and are served only by `/api/homework/file/[kind]/[id]`, which checks group membership / ownership on every request.
- **Demo data:** `pnpm db:seed:demo` adds tasks in every state (due, overdue, graded, late, returned, unreviewed, closed, draft); `-- --reset` removes them with the demo users.
- **Checks:** `pnpm e2e:homework` (needs the production server running) drives the whole flow in a browser and removes its own data.

## Parents (Stage 4)

A fourth role, `PARENT`, sees their children's attendance, homework, results, schedule, payments and announcements on a phone, and can change nothing.

- **Model:** `ParentStudent` (parent, student, relation FATHER / MOTHER / GUARDIAN, status ACTIVE / DISCONNECTED, who linked and when, who disconnected and when). A parent can have several children; a student can have up to four parents. The migration is additive. `User.guardianPhone` and the existing guardian Telegram messages are untouched; when a student has no guardian phone yet, the first parent's phone is stored there.
- **Accounts:** a parent cannot register or pick a child. An admin adds the parent on the student page (name, phone, relation) and gets a one-time temporary password; the first login forces a password change. A phone that already belongs to a parent attaches the child to the SAME account. A disconnected link hides the child at once and keeps the history; it can be reconnected. Link / unlink / create / password reset are audited.
- **Pages:** `/parent` (children), `/parent/[childId]?tab=overview|schedule|attendance|homework|progress|payments|announcements`, `/parent/[childId]/homework/[id]`, `/parent/notifications` (+ `/settings`), `/parent/profile`. A child who is not an ACTIVE link of the signed-in parent answers 404. Every loader goes through `childFor()` (`can(user, "child:read", ...)`); the role is false for every other action in `src/lib/permissions.ts`, so write actions refuse it.
- **Privacy:** a student never sees parents; a teacher sees the active parents of students in their own groups only while the setting "teacher sees parent phone" is on (default on); parents see only their own family's payments.
- **Messages:** existing notices (absence, payment due / overdue) also reach linked parent accounts, plus new ones: homework graded / returned, a lesson reminder (configurable minutes before) and a weekly report (day and time configurable, Tashkent time). Legacy guardian Telegram chats get the reminder and the weekly report too. Quiet hours apply; every message is idempotent (`dedupeKey` per parent). Settings: admin, Telegram settings, "Parents".
- **Demo data:** `pnpm db:seed:demo -- --reset` adds a father with two children and a mother of the first child (`parent1@demo.invalid`, phone +998777900001; same `DEMO_SEED_PASSWORD`).
- **Checks:** `src/lib/parent-db.test.ts` (database), `pnpm e2e:parents` (production server, 34 checks), `pnpm smoke` includes the parent role.

## Excel import of students (Stage 5)

Admin only: **Admin > Excel import** (`/admin/import`, also linked from the students page).

- **Template:** downloadable `.xlsx` in the current language: headers, a note on every header, three example rows (marked "Namuna qator", never imported), an explanation sheet and the list of existing groups (drop-down). Columns are recognised by their header in any order (uz / ru / en names and common synonyms); unknown columns are reported and ignored.
- **Check first:** `.xlsx` or `.csv` (up to 2 MB, 1000 rows; the file CONTENT is checked, not just the name; formulas are read as stored values and never executed). Every row is `ready`, `error` or `duplicate` with the reason in the chosen language. Duplicates: a phone repeated in the file, or a student already in the database. A phone of a teacher / admin / parent is an error. The not-imported rows can be downloaded as Excel with the same columns plus the reason, fixed and uploaded again.
- **Import:** only `ready` rows, after a confirmation (how many are added / skipped). The file is read and checked again on the server. Each row is written on its own, so one failure never cancels the others. Student account with a one-time password (change forced at the first sign-in, bcrypt cost 10), group enrollment (a group over its capacity gets a warning, the import goes on), the monthly amount is stored as the student's own price (`Enrollment.monthlyFeeOverride`) only when it differs from the group price, and a parent phone creates or reuses the parent account with the Stage 4 rules.
- **History:** `ImportBatch` / `ImportRow` (who, when, counts, outcome of every row) and an `import.students` audit entry. The file and the passwords are never stored.
- **Passwords file:** the Excel with the one-time passwords of the new students and parents is built in memory and downloaded once right after the import. It is confidential and cannot be downloaded again.
- **Unattached uploads:** `pnpm uploads:orphans` lists homework / library files that belong to nothing and are older than 7 days (nothing is deleted); `pnpm uploads:orphans -- --delete` deletes exactly that list. `--days=N` changes the age.
- **Checks:** `import-core.test.ts`, `import-db.test.ts`, `orphan-uploads.test.ts`, `pnpm e2e:import` (production server, 29 checks with a generated sample workbook).

## Closed access, payment receipts and the Telegram bot menu (Stage 6)

**Closed access.** Open sign-up is switched off: `/register` is only an explanation page (with the center's contacts); `registerAction` refuses everything. Accounts are created by the admin (students, teachers, staff, parents), each with a temporary password and a forced change at the first login. The admin can issue a new temporary password for a student, teacher, staff member or parent (audited; old sessions end). Existing accounts keep working.

**Payment receipts (chek).** A student (or a parent for a linked child) sends an image/PDF (max 5 MB, checked by its bytes), the amount, the payment date, the month and a note, on the website (`/payments`, the child's *Payments* tab) or in the bot. The admin queue is `/admin/receipts`: image, amount, student and debt side by side. *Approve* records one payment with a receipt number (the admin may correct the amount and pick the method); a receipt can never be approved twice and a decided receipt is never edited (undo = void the payment). *Reject* needs a reason. The student and the parent are told (website + Telegram). Audit: `receipt.submit`, `receipt.approve`, `receipt.reject`. Files are private (`storage/r/`, served only through `/api/receipts/[id]/file` with a permission check).

**Bot menu.** The bot is part of the same app (same database and the same `can()` rules); on every message the chat is mapped to the linked, active user again and only that role's data is returned. Linking: send your **own** Telegram contact (the phone must belong to an account; someone else's contact does not work, an account already linked to another chat is refused) **or** type the one-time code an admin issues (button *Telegram code* on a person; 8 characters, valid 24 h, single use, stored hashed; guesses are rate limited). Menus: student, parent, teacher, admin (see `src/lib/bot-texts.ts`). Receipt in the bot: photo → amount → month → the admins get a card with *Approve / Reject* buttons. *Forgot password* starts the normal reset flow; *Notifications* toggles the same per-type switches as the website (quiet hours are the center-wide setting, shown read-only). Language: Uzbek by default, Russian/English selectable. Without `TELEGRAM_BOT_TOKEN` the simulator is used and the site works as before.

**Webhook or polling?** *Polling* (the app asks Telegram for updates) is only for local development: it needs a running process and has no authentication of its own. *Webhook* (Telegram calls `POST /api/telegram/webhook`) is for production: instant, no idle polling, and the call is verified with the secret header `x-telegram-bot-api-secret-token` (`TELEGRAM_WEBHOOK_SECRET`, ≥ 16 characters; requests without it are refused). In production set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`, `APP_URL` (https) and register the webhook with `setWebhook`.
