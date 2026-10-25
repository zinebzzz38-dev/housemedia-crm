# Production readiness report

Branch `main`. Implementation phases D-1 `a9c5e5a`, D-2 `b93fe6b`, D-3 `fdf5e4f`, D-4 `d544e6b` (all present in history),
followed by the readiness commits listed in §7. No git remote is configured; nothing has been pushed or deployed, and
the hosted Supabase project has not been contacted.

**Verdict: READY FOR STAGING.** The application, database and documentation pass every check that can run without
the hosted environment. Production deployment needs the steps in §6, which only the operator can do: inspecting
the hosted project's migration state, a verified backup, the Auth/SMTP configuration, a host, and a staging smoke
test.

## 1. Verified architecture

* **App:** Next.js 16.4.2 (App Router, Cache Components, `src/proxy.ts`), React 19.3, next-intl (English / Arabic RTL),
  Tailwind 4. Server Components and Server Actions; every action re-checks the session (`requireActiveUser`).
* **Data and auth:** Supabase (Postgres 17, GoTrue Auth, PostgREST) through `@supabase/ssr`, acting as the signed-in
  user, so Row Level Security applies to every query. The secret key is used server-side only, to send invitations.
* **Database:** 15 migrations; RLS on all 14 public tables; access helpers and guards in the `private` schema (not
  exposed through the API); workflow changes only through SECURITY INVOKER RPCs plus guard triggers.
* **Hosting:** not defined in the repository (no Vercel/Docker/CI configuration). Requirements are in
  `ENVIRONMENT_CONFIGURATION.md` §2.

## 2. Checks run on the final code (Supabase Local, Windows, Node 24)

| Check | Command | Result |
|---|---|---|
| Type check | `npm run typecheck` | pass |
| Lint | `npm run lint` | pass (0 problems) |
| Unit tests | — | **none exist** in this project; logic is covered by the database and end-to-end suites below |
| Database / RLS (pgTAP, throwaway DB) | `npm run test:db` | **411/411** (20 + 102 + 97 + 66 + 66 + 60) |
| Multi-session races and isolation | `npm run test:db:concurrency` | **45/45** (incl. new task-action races T1–T3) |
| Upgrade of populated DB + rollback rehearsal | `npm run test:db:upgrade` (new) | **15/15** |
| Trust model (real GoTrue/PostgREST/Studio) | `npm run test:e2e:auth` | **28/28** |
| Delivery workflow via real API | `npm run test:e2e:delivery-api` | **49/49** |
| Security probe via real API | `npm run test:e2e:security` (new) | **25/25** |
| Browser end-to-end, Microsoft Edge | `npm run test:e2e:app` | **106/106** (incl. 390 px checks, password reset) |
| Browser end-to-end, Google Chrome | `E2E_BROWSER_CHANNEL=chrome npm run test:e2e:app` | **106/106** |
| Production build | `npm run build:local` | pass |
| Dependency audit | `npm audit` | 0 vulnerabilities |
| UX / a11y sweep (13 signed-in + 4 signed-out pages × 390/768/1280 px × EN/AR; focus, dialogs) | scratch script, Edge and Chrome | 116 checks, 0 problems |
| Secrets | build bundles, staged files, full git history | none found |

**Not run / not verifiable here:** Firefox and Safari/WebKit (Playwright's own browser builds are not installed;
installing them was not done); anything against the hosted Supabase project or a real host; real email delivery
(local Mailpit only); load testing (not meaningful for a three-person team, and not done).

Baseline before this work (HEAD `d544e6b`): type check, lint and build passed; 411 / 36 / 28 / 49 / 94 passing;
0 audit findings. No pre-existing test failures.

## 3. Security findings

| Area | Finding | Status |
|---|---|---|
| Authorization (real API) | Anonymous, member and deactivated-token attacks: self-grant admin, change others' status, invitations, private client data directly / via 3 embedded paths / via filter oracle, guessed task IDs, reassign / rename / delete others' tasks, forged comment author, fake workflow events, self-approval, direct status / final-link / approval-stamp PATCH | **No defect**; all refused, data unchanged (S1–S25) |
| Private client data | `clients` has no contact/note columns; `client_private` is manager-only for select/update, no insert/delete grants | **No defect** |
| Privileged functions | 27 SECURITY DEFINER functions: all owned by `postgres`, `search_path=''`, none executable by `anon`; trigger functions have no EXECUTE grant; all 12 callable public functions are SECURITY INVOKER | **No defect** |
| Clickjacking / headers | No security headers; `X-Powered-By` exposed | **Fixed**: CSP `frame-ancestors 'none'`, `X-Frame-Options: DENY`, nosniff, Referrer-Policy, Permissions-Policy, HSTS; header removed |
| Proxy configuration | With the Supabase variables missing, the proxy passed requests through unchecked (pages then failed) | **Fixed**: fails closed with 503 |
| Account recovery | No way to recover a forgotten password without a developer | **Fixed**: "Forgot your password?" with a neutral answer (no account discovery), single-use link built from the Site URL (not request headers) |
| Concurrency | Concurrent workflow actions not covered | **No defect**; races T1–T3 added |
| Secrets | none in bundles, staged files or history; backups are now git-ignored | **No defect** |

Residual: invitation links are built from the request's `Host`/`X-Forwarded-Host` and rely on the Supabase redirect
allow-list, which must contain only the production domain (`ENVIRONMENT_CONFIGURATION.md` §3). There is no
`script-src` Content-Security-Policy (Next.js inline scripts; a nonce-based policy would make every page dynamic).

## 4. Fixed defects (functional and UX)

* **Phone layout:** Settings → Team, Leads, Pipeline and the Sales tabs could widen the page on phones
  (absolutely positioned screen-reader labels escaped non-positioned scroll wrappers). Long unbreakable content blew
  out grid layouts (project page).
* **Error handling:** an unexpected failure showed the bare framework error page; now a branded page with
  "Try again", "Go to My Work" and a reference code (plus a bilingual root-level fallback).
* **Honest counts:** My Work queue headings showed the display limit as if it were the total; the clients list cut
  at 200 silently. Both now show the true total and say when a list is cut.
* **Contrast:** small grey text (timestamps, metadata) was below WCAG AA; raised to ≥ 4.5:1.

## 5. Database and migrations

* **Clean install:** all 15 migrations, then 411 pgTAP checks: pass.
* **Upgrade (the production case):** 12 pre-delivery migrations + realistic data (5 accounts incl. a deactivated one,
  240 leads in every stage, 144 follow-ups, 432 stage-history and 480 activity rows), then D-1…D-3 each in a single
  transaction: applied; existing rows byte-for-byte unchanged; nothing auto-created; resulting schema, grants and
  policies **identical** to a clean install; conversion, refusal of unconfirmed leads, stage counts and stage changes
  work on the old data; a deactivated pre-existing account cannot be given work.
* **Rollback:** `docs/release/delivery-rollback.sql` (guarded) rehearsed: schema back to pre-upgrade except the enum
  value `converted_to_client`, business data unchanged.
* **Irreversible:** that enum value; delivery data deleted by a rollback; data entered after a restored backup.
* **Unverified:** the hosted project's actual migration state and any drift (runbook §3); behaviour of `supabase db
  push` on the hosted project (the upgrade test mimics it with one transaction per file).

## 6. Release blockers and remaining work

**Must be done before launch (operator, remote — not done here):**
1. Inspect the hosted project's migration state (`migration list`); resolve any drift.
2. Take and verify a backup (`npm run backup:verify`).
3. Configure Auth on the hosted project: Site URL, redirect URLs (production domain only), sign-up off, password
   rules, the invite **and** reset-password templates, custom SMTP.
4. Choose and configure the host (HTTPS, three variables, secret key secret).
5. Create the first administrator if the project is fresh.

**Must be verified in staging (or, if the owner accepts the risk, in production right after deployment):**
* `db push` of the missing migrations on a copy of the real schema; counts unchanged.
* Invitation and password-reset emails delivered through the real SMTP, with links on the real domain.
* The full smoke test in the runbook §9, as admin and as a member, on phone and desktop.
* Security headers present behind the real host/CDN.

**Optional, not blocking:**
* Firefox / Safari testing (install Playwright browsers, or test by hand on the team's devices).
* Notifications, Audits and Reports (placeholders; out of v1 scope).
* A global task list beyond My Work's 200 / 50 display limits (not needed at current volume; the limit is stated).
* Error monitoring for the host (server logs carry the error reference shown to users).

## 7. Commits of this readiness work

| Commit | Content |
|---|---|
| `8960606` | Security hardening: password reset, headers, fail-closed proxy, API security probe |
| `8dbbd3a` | Migration safety: upgrade test, rollback rehearsal, task-action races |
| `3d21948` | UX hardening: error pages, mobile overflow, contrast, honest My Work counts |
| `112a283` | Clients list count, backup verifier, release documentation |
