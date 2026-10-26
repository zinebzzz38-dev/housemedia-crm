# HouseMedia CRM

Internal CRM for HouseMedia: lead management, outreach tracking, follow-ups, and social media audits for real estate offices and brokers in Saudi Arabia and the Gulf.

## Status

| Phase | Scope | Status |
|---|---|---|
| 0–1 | Next.js scaffold, app shell, English/Arabic with RTL | Done |
| 2 | Supabase accounts, roles, invitations, RLS and security tests | Done (local) |
| 3 | Auth, team admin, leads, search/filters, pipeline, follow-ups, dashboard | Done (local) |
| D-1 – D-4 | Delivery: clients, projects, tasks, review / client approval / delivery, My Work home, Sales area (design: `docs/product-audit/08-delivery-workflow-design.md`) | Done (local) |
| Later | Audits, reports, message templates, notifications, financials | Not started |

Everything has been verified against **Supabase Local** only. Nothing has been pushed to the remote project.

**Releasing:** start with [docs/release/RELEASE_CHECKLIST.md](docs/release/RELEASE_CHECKLIST.md). The release package also
contains the [readiness report](docs/release/PRODUCTION_READINESS_REPORT.md), [deployment runbook](docs/release/DEPLOYMENT_RUNBOOK.md),
[environment configuration](docs/release/ENVIRONMENT_CONFIGURATION.md), [backup and recovery](docs/release/BACKUP_AND_RECOVERY.md)
and the [team guide](docs/release/TEAM_USER_GUIDE.md). The next step is the
[staging launch plan](docs/release/STAGING_LAUNCH_PLAN.md); the free-plan variant (Netlify Free, Supabase Free, Resend
Free) with the backup and restore procedure is the [free launch plan](docs/release/FREE_LAUNCH_PLAN.md).

## Requirements

- Node.js 20.9 or newer (required by Next.js 16; developed on Node 24), npm
- Docker Desktop and the Supabase CLI (installed as a dev dependency: `npx supabase`)

## Run locally (Supabase Local)

```bash
npm install
npx supabase start            # local Postgres, Auth, Studio (http://127.0.0.1:54323), Mailpit (http://127.0.0.1:54324)
npx supabase migration up --local
npm run dev:local             # http://localhost:3000
```

`dev:local` / `build:local` / `start:local` take the Supabase URL and keys from `supabase status` and pass them as
process environment variables, so they **override `.env.local`** (which may point at the remote project). They
refuse to run unless the API is on localhost and never print keys. Plain `npm run dev` uses `.env.local`.

Invitation emails are delivered to **Mailpit** locally. Real delivery needs custom SMTP in the Supabase project
(`[auth.email.smtp]`) and the server-only env var `SUPABASE_SECRET_KEY`.

### First administrator (one time, trusted database session)

Public sign-up is disabled. The first admin is created with the one-time bootstrap function, which only runs from
a trusted database session (it refuses any request carrying a JWT):

1. Studio → Authentication → Users → **Invite user** with the owner's email (redirect URL:
   `http://localhost:3000/en/auth/confirm`).
2. Open the email in Mailpit, follow the link and set a password. The account is created **pending**.
3. Studio → SQL Editor (runs as `postgres`): `select private.bootstrap_first_admin('<owner email>');`
4. Sign in. Further team members are invited from **Settings → Team**; their account activates when they accept.

The end-to-end tests never use your own accounts: they sign in with dedicated local test accounts
(`e2e-*@example.com`, created by `e2e/lib/local-accounts.mjs` with random passwords reset on each run).

### Supabase environment variables

Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
from the Supabase dashboard. `SUPABASE_SECRET_KEY` (server-only) is needed only to send invitation emails. Never put
the secret / service_role key in a `NEXT_PUBLIC_` variable.

Reusable clients live in `src/lib/supabase/`: `client.ts` (browser), `server.ts` (Server Components and actions,
acts as the signed-in user under RLS) and `admin.ts` (server-only, used solely to send invitation emails).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev:local` | Development server against Supabase Local |
| `npm run build:local` / `start:local` | Production build / server against Supabase Local |
| `npm run lint` | ESLint |
| `npm run typecheck` | Generate route types and run the TypeScript compiler |
| `npm run test:db` | pgTAP suites (`supabase/tests/database`) on a throwaway Postgres container with all migrations |
| `npm run test:db:upgrade` | Upgrade of a populated pre-delivery database to the delivery migrations, plus a rollback rehearsal (throwaway containers) |
| `npm run test:db:concurrency` | Multi-session tests (races, isolation levels, invitation expiry) on a throwaway container |
| `npm run test:e2e:auth` | Real PostgREST / GoTrue / Studio checks of the trust model on Supabase Local |
| `npm run test:e2e:app` | Browser end-to-end test (installed Microsoft Edge; `E2E_BROWSER_CHANNEL=chrome` for Chrome) — needs `npm run start:local` running |
| `npm run test:e2e:security` | Real-API attack probe: anonymous, member and deactivated-token attempts on roles, private client data and other people's work |
| `npm run test:e2e:delivery-api` | Real-API checks of clients, projects, tasks and the review / delivery flow on Supabase Local |
| `npm run backup -- --out <folder>` | Backup of a Supabase database (`SUPABASE_DB_URL` in the environment, or `--local`): data, schema, migration history, full archive, manifest; keeps 8 |
| `npm run backup:drill [-- --data <data.sql>]` | Restores a backup into a throwaway local Supabase stack and proves it (row-for-row, auth triggers, RLS, sign-in), then deletes it |
| `npm run backup:verify -- <file>` | Checks that a `pg_dump -Fc` backup is readable and contains every CRM table (read-only) |
| `npm run db:types` | Regenerate `src/lib/supabase/database.types.ts` from the local schema |

## Access model (enforced in the database)

- **Accounts:** invitation-only; only active admins invite, change roles, activate or deactivate. The last active
  admin can never be removed. Pending and deactivated accounts have no access.
- **Leads:** admins and strategists see and manage all leads. Everyone else sees a lead only as its **owner** or a
  **collaborator**. Sourcing a lead grants nothing. `created_by` is stamped from the session; `sourced_by` is set
  once; only admins/strategists change `owner_id`. Leads are archived, never deleted.
- **Pipeline:** stage history is written by a trigger. Reopening won/lost needs an admin or strategist. Only an
  admin confirms a contract (on a won lead); nothing is created automatically.
- **Follow-ups:** assignees must have access to the lead. The assignee changes status only; managers, project
  managers on the lead, the lead owner and the creator can edit or reassign. Cancelled, never deleted.
- Times are stored as `timestamptz` and shown in **Asia/Riyadh** (`src/lib/time.ts`).

## Stack

- **Next.js 16** (App Router, Cache Components) with **TypeScript**
- **Tailwind CSS 4**
- **next-intl** for English/Arabic
- **lucide-react** icons
- **Supabase** (Auth, PostgreSQL with Row Level Security) via `@supabase/ssr`

## Project structure

```
messages/
  en.json, ar.json        All UI text. Add every new key to both files.
src/
  proxy.ts                Locale prefix, Supabase session refresh, redirect to login without a session
  i18n/
    routing.ts            Locales (en, ar), default locale, text direction
    request.ts            Loads the messages for the current locale; time zone
    navigation.ts         Locale-aware Link / useRouter / usePathname / redirect
  lib/
    auth.ts               Server-side current user (roles and status from the database)
    supabase/             Clients and generated database types
  app/[locale]/
    layout.tsx            Root layout: <html lang dir>, fonts
    (auth)/               login, auth/confirm (invite links), auth/set-password, account (pending/deactivated)
    (app)/                Signed-in CRM with the app shell: My Work (home), clients, projects, tasks,
                          Sales (overview at /sales; leads, pipeline, follow-ups keep their URLs), settings/team
  components/             App shell, forms, follow-up items, shared UI
supabase/
  migrations/             Schema, RLS policies and guards (never edit an applied migration; add a new one)
  tests/                  pgTAP suites, multi-session and end-to-end checks
e2e/                      Browser end-to-end test
```

## Themes and branding

- **Light, dark and system themes.** The preference is stored in the browser (`localStorage` key `hm-theme`), never in
  the database. `<html data-theme="light|dark">` is set before the first paint by the inline script from
  `src/lib/theme.ts`; the header menu and Settings → Appearance share one store (`src/components/theme-control.tsx`).
- **Colours are tokens.** Components keep using Tailwind's `slate-*`, `brand-*` and status colours; the dark theme
  re-points those CSS variables in `src/app/globals.css`. Never use `white`/`black` for surfaces or text: use
  `bg-surface` (cards, panels, dialogs), `bg-field` (inputs), `text-on-brand` (text on `bg-brand-600`) and
  `bg-backdrop` (overlays). Use `dark:` only for a deliberate exception.
- **Logo.** The official logo as supplied is `public/brand/LOGO.JPG.jpg` (kept unchanged). `npm run brand:assets`
  derives the transparent light/dark-ink files in `public/brand/` and the app icons (`src/app/icon.png`,
  `apple-icon.png`, `favicon.ico`). Use the `HouseMediaLogo` component (`src/components/house-media-logo.tsx`)
  wherever the logo is shown.

## Languages and RTL

- English is the default. The browser language is deliberately ignored; Arabic is shown only when chosen.
- The locale is part of the URL (`/en/leads`, `/ar/leads`). `<html dir="rtl">` is set for Arabic.
- Use Tailwind **logical** utilities so layouts mirror automatically: `ms-*`/`me-*` instead of `ml-*`/`mr-*`, `ps-*`/`pe-*`, `start-*`/`end-*`, `border-s`/`border-e`, `text-start`/`text-end`.
- Always import `Link`, `useRouter` and `usePathname` from `@/i18n/navigation`, not from `next/link` or `next/navigation`, so the locale is kept.
- Translation keys are type-checked against `messages/en.json`. A missing or misspelled key fails `npm run typecheck`.
