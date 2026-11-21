# Learning center platform

Next.js 15 (App Router) · TypeScript strict · Tailwind 3 · Framer Motion · next-intl (uz/ru/en) · next-themes · Prisma (SQLite dev, PostgreSQL-compatible) · Zod · Recharts.

```bash
pnpm install
cp .env.example .env
pnpm db:generate
pnpm dev        # http://localhost:3000
```

- Brand (name, tagline, domain, contacts): `src/config/brand.ts`. Translations use `{{brand}}` tokens, injected in `src/i18n/request.ts`.
- Design tokens (light/dark CSS variables): `src/app/globals.css`.
- Roadmap: Step 1 foundation (done) → Step 2 auth/onboarding → … → Step 9 deployment.
- Design references were expected in `docs/design-refs/` but were not present in the repository when Step 1 was built.
