# Learning center platform

Next.js 15 (App Router) · TypeScript strict · Tailwind 3 · Framer Motion · next-intl (en default, uz, ru) · next-themes · Auth.js v5 (credentials, JWT) · Prisma (SQLite dev, PostgreSQL-compatible) · Zod · sharp · Vitest.

## Run

Needs Node 22 and pnpm 10 (`corepack enable` once, or `npm i -g pnpm`).

**Windows (PowerShell)**

```powershell
pnpm install
Copy-Item .env.example .env            # then open .env and set AUTH_SECRET, QR_SECRET and CRON_SECRET (see below)
pnpm exec prisma migrate deploy        # creates prisma\dev.db
pnpm dev                               # http://localhost:3000  (/ redirects to /en)
```

Random secrets in PowerShell (paste the output into `.env`; 32+ characters):

```powershell
[Convert]::ToBase64String((1..33 | ForEach-Object { Get-Random -Maximum 256 }) -as [byte[]])
```

**macOS / Linux**

```bash
pnpm install
cp .env.example .env                   # then set AUTH_SECRET: openssl rand -base64 33
pnpm exec prisma migrate deploy
pnpm dev
```

`.env` is plain `NAME="value"` lines, one per line (Notepad, VS Code, anything). Save it as UTF-8; `.gitattributes` keeps every text file
LF on all systems, so a Windows checkout does not fill the diff with line-ending changes.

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
It never prints the password. Log in at `/en/login` with the phone number; admins land on `/admin`.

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
| `DATABASE_URL` | Prisma connection string (`file:./dev.db` for SQLite) |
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
`pnpm typecheck` · `pnpm test` · `pnpm check:routes` · `pnpm smoke` · `pnpm clean` · `pnpm create-admin` · `pnpm db:seed:demo` · `pnpm db:seed:demo:reset`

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

## Payments and debtors (Step 5, B1: rules, data and API; screens come next)

- **Money** is whole UZS (`formatUzs(450000,"uz")` → `450 000 soʻm`, `UZS`, `сум`). Dates are Asia/Tashkent calendar days; every function takes `now`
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
- Tests: `pnpm test` builds a throw-away SQLite database from the migrations for the money tests.
