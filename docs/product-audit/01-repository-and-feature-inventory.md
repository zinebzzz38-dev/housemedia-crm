# 01 — Repository and feature inventory

**Audit date:** 2026-10-24 · **Repository state:** commit `3fee570` (initial commit, branch `main`, no remote)
**Method:** read-only inspection of the repository. Docker / Supabase Local were not running during the audit, so no
database, browser or build checks were executed on 2026-10-24 (see [05](05-validation-and-test-report.md)).

Evidence labels: **VERIFIED** (code, schema or a test result), **OBSERVED** (seen in a running app or reproducible
scenario), **INFERRED** (plausible from evidence, not verified), **UNKNOWN** (not enough evidence).

## 1. Repository state

| Item | Finding | Label |
|---|---|---|
| Version control | Before this audit the branch `main` had **no commits**; all files were untracked. The initial commit `3fee570` (99 files) was created on 2026-10-24 after a secret scan. No remote is configured. | VERIFIED |
| Secrets | `.env.local` is git-ignored (`.env*` with `!.env.example`). The secret scan of the 99 committed files found no keys, tokens, private keys, connection strings, the remote project host or personal email addresses. `.env.example` contains names only. | VERIFIED |
| `.env.local` | Contains `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, pointing at the **remote** Supabase project. No `SUPABASE_SECRET_KEY`. (Names only; values not inspected into this report.) | VERIFIED |
| Documentation | `README.md` (setup, first-admin procedure, scripts, access model). No other product documentation before this audit. | VERIFIED |
| TODO / FIXME markers | None in `src/`, `supabase/migrations/`, `e2e/`, `scripts/`. | VERIFIED |

## 2. Technology stack

| Layer | Technology | Evidence |
|---|---|---|
| Framework | Next.js 16.4.2 (App Router, Cache Components, Partial Prefetching), React 19.3 | `package.json`, `next.config.ts` |
| Language | TypeScript (strict) | `tsconfig.json` |
| Styling | Tailwind CSS 4, brand tokens in `src/app/globals.css` | |
| i18n | next-intl 4.14 (English default, Arabic with RTL) | `src/i18n/*`, `messages/en.json`, `messages/ar.json` |
| Backend | Supabase: Auth (GoTrue), PostgreSQL with RLS, PostgREST, accessed with `@supabase/ssr` / `@supabase/supabase-js` | `src/lib/supabase/*` |
| Data access | Server Components and Server Actions only; no client-side Supabase queries | `src/app/**/actions.ts`, pages |
| Request gate | `src/proxy.ts` (locale prefix, session refresh, login and account-status redirects) | |
| Tests | pgTAP on throwaway Postgres containers, multi-session Node harness, PostgREST/GoTrue checks, browser test via `playwright-core` driving installed Edge | `supabase/tests/**`, `e2e/crm.e2e.mjs` |
| Size | 4,205 lines of TypeScript/TSX (excluding generated types), 12 SQL migrations | `wc -l` |

## 3. Routes

| Route | Purpose | Status |
|---|---|---|
| `/[locale]/login` | Email + password sign-in | Implemented and verified (historical) |
| `/[locale]/auth/confirm` | Invitation link landing (token_hash) | Implemented and verified (historical) |
| `/[locale]/auth/set-password` | Set password after invitation | Implemented and verified (historical) |
| `/[locale]/account` | Pending / deactivated account status | Implemented and verified (historical) |
| `/[locale]` | Dashboard (metrics, stages, today, meetings, activity) | Implemented; queries verified in code |
| `/[locale]/leads`, `/leads/new`, `/leads/[id]`, `/leads/[id]/edit` | Lead list, create, detail, edit | Implemented and verified (historical) |
| `/[locale]/pipeline` | Leads grouped by stage, stage-change menu | Implemented and verified (historical) |
| `/[locale]/follow-ups` | Follow-up views (open, overdue, today, upcoming, completed) | Implemented and verified (historical) |
| `/[locale]/settings` | Profile name, language, team link | Implemented |
| `/[locale]/settings/team` | Admin: invitations, roles, activation / deactivation | Implemented and verified (historical) |
| `/[locale]/audits` | Placeholder: empty state + disabled "New audit" button | **UI-only placeholder** |
| `/[locale]/reports` | Placeholder: empty state | **UI-only placeholder** |

"Historical" = verified by the test runs of 2026-10-19/20, not re-run on 2026-10-24.

## 4. Database entities (public schema)

| Table | Purpose |
|---|---|
| `profiles`, `user_roles`, `account_invitations` (+ `private.bootstrap_state`) | Team accounts, global roles, admin invitations, one-time first-admin record |
| `leads` | Prospective clients (real estate offices / brokers): contact, location, links, source, services, stage, owner, sourced_by, created_by, archive, contract confirmation |
| `lead_collaborators` | Team members working on a lead |
| `follow_ups` | Sales follow-up tasks on leads (type, due, assignee, priority, status) |
| `lead_stage_history`, `lead_activities` | Trigger-written stage history and activity timeline |

Roles enum: `admin`, `strategist`, `project_manager`, `member` (migration `20261018120000`, line 71).
**There are no tables for clients, projects, campaigns, content, tasks/deliverables, files, reviews or approvals**
(VERIFIED: every `create table` in `supabase/migrations/`). No Supabase Storage usage in `src/` (VERIFIED).

## 5. Feature inventory

| Feature | Classification | Evidence |
|---|---|---|
| Invitation-only accounts, sign-in/out, sessions, set password | Implemented and verified (historical) | e2e T1–T5, U1–U3, O1 |
| Deactivated / pending accounts blocked, including existing sessions | Implemented and verified (historical) | e2e A2–A11 |
| Team administration (invite with role, revoke, roles, activate/deactivate, last-admin protection) | Implemented and verified (historical) | e2e T1–T4, A1; pgTAP |
| Lead CRUD, archive, provenance (owner / sourced_by / created_by) | Implemented and verified (historical) | e2e L1–L3; pgTAP L-series |
| Search, filters, sorting, pagination | Implemented and verified (historical) | e2e S1–S5 |
| Pipeline with trigger-recorded stage history, won/lost rules | Implemented and verified (historical) | e2e P1–P3; pgTAP P-series |
| Admin-only contract confirmation on a won lead | Implemented and verified (historical, DB level) | pgTAP P8–P9 |
| Follow-ups: assignment, status, views, completion on timeline | Implemented and verified (historical) | e2e F1–F6; pgTAP F-series |
| Dashboard metrics from real queries | Implemented; not separately tested | `src/app/[locale]/(app)/page.tsx` |
| English / Arabic with RTL | Implemented and verified (historical) | e2e I1–I2 |
| Password recovery ("forgot password") | **Not implemented** (confirm route accepts `recovery`, but no request page or `resetPasswordForEmail` call) | `src/` grep |
| Audits, Reports, Message templates | **Planned, UI-only placeholders** | `audits/page.tsx`, `reports/page.tsx`, `settings/page.tsx` |
| Clients, projects, content production, design/video tasks, review, approval, delivery | **Not implemented** | schema |
| Notifications (email/push) | **Not implemented**; due/overdue indicators in the UI only | `src/` grep |
| File uploads | **Not implemented** | `src/` grep |
| Production deployment (remote Supabase) | **UNKNOWN**: remote database state never inspected; migrations not applied by this work | — |

## 6. Main flows traced (code → database)

* **Sign-in:** `login-form.tsx` → `signIn` (`(auth)/actions.ts`) → `supabase.auth.signInWithPassword` → cookies; every
  request → `proxy.ts` (`getClaims`, profile status) → pages → `requireActiveUser()` (`src/lib/auth.ts`).
* **Lead create:** `lead-form.tsx` → `createLead` (`leads/actions.ts`) → insert under RLS → triggers
  `guard_lead_insert`, `record_lead_changes` (history + activity) → redirect to detail.
* **Stage change:** pipeline / detail form → `changeStage` → RPC `change_lead_stage` (SECURITY INVOKER) → guard
  `guard_lead_update` → history trigger.
* **Invitation:** team page → `inviteMember` → insert `account_invitations` as the admin (RLS + guard) → Auth admin
  API `inviteUserByEmail` (server-only secret key) → email → `/auth/confirm` → trigger activates the account and
  grants the invited role.
