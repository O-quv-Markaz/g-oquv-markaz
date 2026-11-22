# Test report: Step 5 (payments and debtors, UI upgrades, setup fixes)

All results below were produced on the **final code** (after the last code change): lint, typecheck, unit tests and a clean production
build first, then every browser suite against `pnpm start` (production build) or `pnpm dev` (Turbopack; only the suites that need the fake
server clock), then the screenshots were reviewed. Environment: Linux container, Node 22, Chromium (Playwright), SQLite, pnpm 10.28 and pnpm 12.21.

## 1. Gate

| Check | Result |
| --- | --- |
| `pnpm check:routes` | OK: 42 pages/routes, 3 layouts, no conflicts |
| `pnpm lint` | no warnings or errors |
| `pnpm typecheck` | clean |
| `pnpm test` | **227 tests in 14 files, all pass** (billing core + real-database money tests, permissions incl. teacher/student/admin money matrix, access rules) |
| `pnpm clean && pnpm build` | compiled successfully, **zero warnings** (a `jose` Edge false positive that was hidden by build caching is now suppressed for that one file) |
| Dev server (`pnpm dev`, Turbopack) | log shows 0 warnings / errors; dev indicator shows no issue badge |

## 2. Browser suites (Chromium)

| Suite | What it covers | Result |
| --- | --- | --- |
| `e2e-full-matrix.cjs` (new) | **816 page loads**: public (3 pages), student (6), teacher (11), admin (14) x EN/UZ/RU x light/dark x 360/768/1024/1440 px. Per load: console errors, React hydration warnings, page errors, failed requests, HTTP 4xx/5xx, horizontal overflow (document and the app-shell scroller), raw translation keys / unreplaced placeholders. 516 screenshots | **0 problems** (first run found 1, fixed, full re-run clean) |
| `smoke-routes.cjs` | 31 routes x 3 locales x 4 roles = 372 requests, expected status / redirect per role (e.g. staff on `/dashboard` is sent to `/admin`, student on `/admin` gets 403) | OK, no 5xx |
| `e2e-step5-landing.cjs` | full-width backgrounds and blobs, burger sidebar open/close (X, Esc, overlay, item), blur + inert + scroll lock, focus trap and restore, separate scrolling, scroll-spy, back to top, invisible scrollbars, 5 widths x 2 themes | 84/84 |
| `e2e-step5-effects.cjs` | grid cursor effect (light/dark, fades, idle loop stops, off on touch / reduced motion), hover grow (small ~1.05, cards ~1.02, no layout shift, not on inputs / paragraphs), animated headline in EN/UZ/RU (plain text first, aria-label, stable layout, settles) | 54/54 |
| `e2e-step5-onboarding.cjs` | onboarding finish screen at 12 widths incl. 1240 px | 12/12 |
| `e2e-step5-shells.cjs` | admin / teacher / student shells x 5 widths x 2 themes: separate sidebar and main scroll, no window scroll, no overflow, hidden scrollbars | 540/540 |
| `e2e-step5-billing-ui.cjs` | billing settings form: validation, persistence, translations | 6/6 |
| `e2e-step5-payments.cjs` (new, dev server, fake clock) | see section 3 | **92/92** |
| `e2e-verify.cjs` (Step 2) | register, onboarding survey, resume, dashboard, login / logout, rate limit, profile edit, avatar and cover upload, role redirects and 403 | 45/45 |
| `e2e-step3.cjs` | forced password change, create teacher, create group with schedule and conflict check, add / transfer / remove students, student pages, permissions, audit log (no passwords in metadata) | 66/66 |
| `e2e-step4.cjs` (dev server, fake clock, emulated geolocation) | two groups scanning the same QR, late, window rejections, check-out, geofence, QR regeneration, finalization and cron idempotency, manual override, cancel / restore lesson | 86/86 |

Mapping to the requested regression list: (1) landing = `step5-landing`, `step5-effects`, matrix; (2) auth = `e2e-verify`, `e2e-step3` (forced password change, redirects, 403);
(3) profile = `e2e-verify`; (4) admin = `e2e-step3`; (5) attendance = `e2e-step4`; (6) payments = `step5-payments`; (7) gate = section 1.

## 3. Payments scenario (`e2e-step5-payments.cjs`)

The script creates its own groups and students (and removes them afterwards) and freezes the server clock at Thu 10 Dec 2026, Tashkent:
invoices are generated lazily with the right periods and a fee snapshot; Debtors tabs (Overdue / Due soon / Paid this month) with amounts,
days overdue / days left, tap-to-call and guardian phone; full payment from a debtor row with "Pay full due", allocation preview and success animation,
double-click creates exactly one payment; partial payment goes to the OLDEST invoice (stored `paidAmount` / status in sync); prepayment leaves credit that is
applied automatically when the next invoice is generated; void needs a reason, keeps the payment (`VOIDED`) and reverses the allocation; invoice adjust needs a reason, keeps the original amount;
payments list filters (status, method, date) and totals equal to the database; group tab (`x / y paid`, expected vs collected); real dashboard cards and lazy chart (demo cards gone);
`/api/cron/billing` protected and idempotent; **teacher**: sees only own groups' debtors / payments / totals, cannot find or open another teacher's student, records a payment for an own student,
no void / adjust, cannot open payment settings; admin switches `teachersCanRecordPayments` off and the teacher loses the record buttons (status stays visible);
**student**: polite banner (no scary words) and payment card, "My payments", online payment marked TEZ KUNDA, cannot open admin pages or read another student's money,
and an overdue student can still open scan, attendance, schedule and profile and is not blocked by the scan API; UZ / RU at 360 / 768 / 1024 / 1440 px with no overflow and no raw keys; zero console errors, page errors or failed requests.

## 4. Bugs found and fixed during this step

| Where | Problem | Fix |
| --- | --- | --- |
| Login / register forms (found by a timing script) | submitted before the page had hydrated, the browser fell back to a GET and put the phone and password into the URL | every client form now has `method="post"` |
| QR page at 1024 px in UZ / RU (found by the matrix) | mode buttons in a narrow card overflowed the scroller by 5-14 px | auto-fit grid |
| Debtors / payments / dashboard tiles at 360 px | long amounts ("38 349 000 soʻm") were clipped | `MoneyStat`: number never breaks, currency wraps beside it |
| Production build | `jose` Edge-runtime warning, hidden by the build cache | suppressed for that single module |
| Step 2 / 3 scripts | encoded old behaviour (admin on `/dashboard` got 403; demo income cards; transfer into a group that had become full after repeated runs) | updated to the new behaviour / pick a group with room |

## 5. What could NOT be verified

* A real **Windows / PowerShell** machine: the Quick start commands use only Node, pnpm and PowerShell basics, but PowerShell is not installed in this container, so none of the PowerShell lines were executed here (`pnpm install`, `gen:secrets`, `db:migrate`, `create-admin`, `dev` and `--port` were run through bash).
* pnpm: the fresh install without manual approval was verified with **pnpm 12.21.0 and 10.28.0** on Linux (node_modules deleted); pnpm.io was not reachable, so the `allowBuilds` setting was taken from what pnpm 12 itself writes in `approve-builds`.
* Real **camera** decoding, real phone **GPS**, Safari and Firefox, print / PDF output of the QR poster after the layout changes (checked once earlier as one page).
* **PostgreSQL**: the schema and the migration SQL avoid SQLite-only features, but nothing was run on PostgreSQL.
* **Native-speaker review** of the new Uzbek and Russian texts.
* **Load**: indexes exist for the debtors and report queries and the demo data has 90+ students, but 300+ students were not load-tested.
* Behaviour of the pre-hydration form fix in a browser with JavaScript disabled (the form posts to the page and shows it again; no sign-in without JS).

## 6. Known cosmetic note (not changed)

The Uzbek modifier letter `ʻ` (U+02BB, in "Toʻlovlar", "Oʻquvchi") is drawn with extra spacing by the heading font; this predates this step and affects all Uzbek headings.
