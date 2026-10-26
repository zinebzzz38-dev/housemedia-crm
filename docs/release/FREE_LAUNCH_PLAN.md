# Free launch plan

A low-cost first launch on free plans: **Netlify Free** (app), **Supabase Free** (separate staging and production
projects), **Resend Free** (Auth email), a **private GitHub** repository. For the administrator and the responsible
developer. Nothing here has been executed against a hosted service; the local verification results are in §13.

Steps are marked 🟢 local · 🟡 reads a hosted service · 🟠 creates/configures an external account · 🔴 changes a hosted
database or live site. 🟠/🔴 (and 🟡 against production) need the approvals in §15.

**Status: READY FOR FREE STAGING.** Not yet ready for a pilot or real client data: see §14 for the exact conditions.

---

## 1. Architecture

```
GitHub (private) ──▶ Netlify site "housemedia-crm" (Free, OpenNext adapter, automatic)
                       ├─ production deploys   (branch main)    https://<site>.netlify.app or crm.<domain>  → Supabase PROD (Free)
                       └─ branch deploys       (branch staging) https://staging--<site>.netlify.app        → Supabase STAGING (Free)
Supabase Auth (each project) ──SMTP──▶ Resend (verified sending subdomain, e.g. mail.<domain>)
Backups: npm run backup (manual / scheduled on the admin's PC) → encrypted storage you control; monthly restore drill
```

One Netlify site serves both environments: production from `main`, staging as a **branch deploy** of `staging`, with
environment variables scoped per deploy context, so staging can never receive production keys. Using one site keeps
everything inside one free credit allowance.

## 2. Verified plan limits (official pages, checked 26 Oct 2026)

| Service | Free plan | What happens at the limit |
|---|---|---|
| **Netlify Free** | 300 credits / month. Production deploy 15 credits; compute 10 credits per GB-hour; bandwidth 20 credits per GB; web requests 2 credits per 10,000. Custom domains with SSL included. | Hard limit: **all projects are paused** ("Site not available") until the next monthly cycle; no credit top-ups on Free; upgrade is the only way out. Community reports (Jul–Sep 2026) describe free teams blocked from deploying despite remaining credits — a known risk, not official. Commercial-use terms are not stated on the pricing page: **confirm in Netlify's terms before launch**. |
| **Supabase Free** | 2 free projects (counted across all organisations you own/administer); 500 MB database per project; 5 GB egress; 50,000 monthly active users; 1 GB file storage. | Projects **pause after 1 week of inactivity** (the app stops working until the owner restores it in the Dashboard; data is kept — restorable for 90 days per a 2024 changelog or 1 year per current docs: check the dashboard). **No automatic backups and no backup downloads on Free.** |
| **Resend Free** | 3,000 emails / month, **100 / day**, SMTP relay included, 3 domains, 30-day log retention. | Sending stops for the day / month. |
| **GitHub** | Private repositories on the free plan (not re-verified today). | — |

Credit estimate for this team (not a guarantee): a few thousand requests/day and a few GB/month of transfer should stay
well under 300 credits **only if production deploys are rare** — every production deploy costs 15 credits (20 deploys
would use the whole month). Batch changes; deploy production at most ~5–8 times a month; watch Team → Usage weekly.
Free hosting is not guaranteed to absorb unusual traffic: a burst can pause the site for the rest of the month.

## 3. Netlify compatibility (verified against the repository)

Netlify deploys Next.js with its OpenNext adapter **automatically** (do not pin it; Netlify updates it on each build).
Per Netlify's current Next.js docs: App Router, Server Actions, Route Handlers, Cache Components, `next/image`, redirects
and rewrites are **fully supported**; middleware (Next 16's `proxy.ts`) runs as **Edge Functions**, where Node.js
middleware cannot use the filesystem or C++ addons.

This app: Next 16.4.2 with `cacheComponents`, Server Actions, one Route Handler (`/[locale]/auth/confirm`), `proxy.ts`
(imports only `next-intl` and `@supabase/ssr` — no filesystem, no native addons), `next/image` with local PNGs, headers
from `next.config.ts`, the `server-only` admin client. **Compatible on paper; not yet proven on Netlify** — a local run
of `netlify build` was not possible in this session (permission declined), so the first staging deploy is the proof.
Two points to check on staging: (1) Netlify evaluates config headers *after* middleware — confirm the security headers
are present on normal pages **and** on the proxy's redirects to `/login`; (2) the theme, sign-in and Server Actions work.

Repository settings added: `netlify.toml` (build `npm run build`, publish `.next`; no secrets, no adapter pin) and
`.nvmrc` = `24` (Netlify reads it; the same Node major the tests ran on). Local workflow unchanged.

## 4. Private GitHub repository

Verified: no git remote; clean tree; history scanned for keys/JWTs/private keys/DB URLs — none; ignored: `.env*`
(except `.env.example`, no values), `.next/`, `node_modules/`, `.netlify/`, `/backups/`, `*.dump`, `supabase/.temp/`.
Brand sources and generated assets are tracked on purpose (`public/brand/`, `src/app/icon.png` …).
The full command sequence (create an **empty private** repo, `git remote add`, `git push -u origin main`, create
`staging`) is in `STAGING_LAUNCH_PLAN.md` §4 and applies unchanged. 🔴 only after the destination is approved.

## 5. Environment variables

The app reads exactly three (search of `src/`, `scripts/`, `e2e/`):

| Name | Visibility | Netlify scope "Production" | Netlify scope "Branch deploys: staging" | Value from |
|---|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | public (compiled into the browser bundle) | prod project URL | staging project URL | Supabase → Project Settings → Data API |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | public | prod publishable key | staging publishable key | Supabase → Project Settings → API Keys |
| `SUPABASE_SECRET_KEY` | **server-only, secret** — mark "Contains secret values" | prod secret key | staging secret key | Supabase → Project Settings → API Keys |

Operator-only (never on Netlify, never in the app): `SUPABASE_DB_URL` for `npm run backup` — set in the admin's shell
for one session (`$env:SUPABASE_DB_URL = Read-Host -MaskInput`). Test-only: `E2E_BASE_URL`, `E2E_BROWSER_CHANNEL`.
Node version comes from `.nvmrc`. Validation without revealing values: `ENVIRONMENT_CONFIGURATION.md` §1 and
`STAGING_LAUNCH_PLAN.md` §5 (503 page = public variable missing; "invitation email unavailable" = secret missing;
search the browser's JavaScript for `sb_secret_` → must find nothing).

## 6. Database protection — backup and restore

### What the standard dumps contain (verified with `supabase db dump --dry-run`, CLI 2.119.0)

| Dump | Includes | **Excludes** |
|---|---|---|
| `db dump` (schema) | `public`, `private` schema | `auth`, `storage`, `extensions`, `supabase_migrations`, `vault`, … — and therefore the app's **three triggers on `auth.users`** (profile creation, email sync, activation) and the `pg_trgm` extension |
| `db dump --data-only --use-copy` | data of **all** schemas incl. `auth.users`/`auth.identities` (password hashes), `public`, `private` | `supabase_migrations`, `auth.schema_migrations`, `storage.migrations`, `extensions`, `vault`, … |
| `db dump --role-only` | custom roles | built-in Supabase roles (this app defines none of its own) |

Not in any dump, recreated by hand: Auth settings (Site URL, redirect URLs, templates, SMTP), API keys, Data API
settings. **Storage:** unused by this app (0 buckets, 0 objects — final deliveries are links). No Edge Functions, cron,
webhooks or Vault secrets.

So a restore that follows the generic "roles + schema + data" recipe would look complete and **silently break
invitations** (no `auth.users` triggers). This app restores differently:

### Strategy: schema from the repository, data from the dump

1. New (or empty) project ← `supabase db push` of this repository's migrations: recreates extensions, tables, policies,
   functions, grants, the `auth.users` triggers and the migration history. **Precondition:** use the repository version
   whose migrations equal the backup's `database_migrations` (recorded in `manifest.json` from `history.sql`).
2. Data ← `data.sql` loaded in one transaction with `SET session_replication_role = replica` (Supabase's documented
   flag; it disables triggers during the load so the app's guards neither refuse nor duplicate historical rows).

### Commands

🟡 Backup (production or staging; reads only):
```powershell
$env:SUPABASE_DB_URL = Read-Host -MaskInput "Session pooler connection string"
npm run backup -- --out D:\HouseMediaBackups          # writes housemedia-<UTC>/ : data.sql, schema.sql, history.sql, full.dump, manifest.json
Remove-Item Env:SUPABASE_DB_URL
npm run backup:verify -- D:\HouseMediaBackups\housemedia-<UTC>\full.dump
```
`full.dump` is an independent `pg_dump` archive of the whole database (second copy). The script keeps the newest 8
backups (`--keep N`), never prints the connection string, and refuses to write inside the repository (except the
git-ignored `backups/`).

🟢 Restore drill (isolated, on the admin's/dev's PC; needs Docker and the Supabase CLI):
```bash
npm run backup:drill -- --data D:\HouseMediaBackups\housemedia-<UTC>\data.sql
```
Starts a throwaway Supabase stack (`hm-restore-drill`, ports 553xx), applies the migrations, loads the data, checks
counts and row-for-row equality, auth triggers, RLS, migration history and a fresh sign-up, then deletes the stack and
its temporary files. Optional: `DRILL_EMAIL` / `DRILL_PASSWORD` in the environment add a sign-in check.

🔴 Real recovery into a **new** Supabase project (never over a project that holds data you still need):
```bash
npx supabase link --project-ref <NEW_REF>        # confirm the printed name is the NEW project
npx supabase db push                             # schema, policies, auth triggers, history
# load data (psql from the Supabase image; DB_URL of the NEW project in the environment, never typed on the command line)
docker run --rm -e PGURL -v D:\HouseMediaBackups\housemedia-<UTC>:/b --entrypoint sh public.ecr.aws/supabase/postgres:17.11.0.002 \
  -c 'psql "$PGURL" --single-transaction -v ON_ERROR_STOP=1 -c "SET session_replication_role = replica" -f /b/data.sql'
```
Then recreate Auth settings, SMTP and API keys (new keys → update Netlify variables → redeploy), and run the smoke test.
If `SET session_replication_role` is refused on the hosted project, stop and contact Supabase support — do not load
the data with triggers enabled.

### Storage, retention, protection

* Store backups **outside the repository**, on an encrypted disk (BitLocker) or an encrypted archive in a cloud folder
  you control. They contain client contact data and password hashes.
* Retention: daily backups on working days, keep 8 (≈ 2 weeks) plus one per month kept for 6 months (copy it aside).
  At this team's size a backup is well under 10 MB.
* Schedule: Windows Task Scheduler on the admin's PC, or run it manually at the end of each working day. An automated
  cloud backup (e.g. a scheduled GitHub Action) would put client data into a third-party service: not prepared; decide
  explicitly later.
* Free plan: **no Supabase backups exist** — the most recent manual backup is the recovery point. Data entered since then
  can only be re-entered by hand.

## 7. Supabase migration procedure (staging, then production)

🟠 Create two Free projects (same region): `housemedia-staging`, `housemedia-prod`. Strong DB passwords in a password
manager. 🟡/🔴 For each, in the repository:
```bash
npx supabase link --project-ref <REF>      # check the printed project name
npx supabase migration list                 # Remote must be empty (new) or a known prefix of Local
npx supabase db push --dry-run              # must list exactly the expected files
npx supabase db push
```
Staging: synthetic data only (`STAGING_LAUNCH_PLAN.md` §6.5 also shows how to rehearse the 12→15 upgrade).
If the existing hosted project (the one `.env.local` points at) is to become production, inspect it first
(`STAGING_LAUNCH_PLAN.md` §6.2) — it may already hold data or migrations. Then run the SQL checks in
`STAGING_LAUNCH_PLAN.md` §7 on each project.

## 8. Authentication and email

Implemented flows: sign-in; invitations from Settings → Team (link `/{locale}/auth/confirm?…&type=invite`, built from the
request host, accepted only if on the redirect allow-list); password reset `/forgot-password` (neutral answer; link
built from the **Site URL**; single use; 1 hour); no public sign-up; first admin via `private.bootstrap_first_admin`.

Per Supabase project (🟠, Dashboard → Authentication):

| Setting | Staging | Production |
|---|---|---|
| Site URL | `https://staging--<site>.netlify.app` | `https://crm.<domain>` (or the site URL) |
| Redirect URLs | `<staging URL>/en/auth/**`, `<staging URL>/ar/auth/**` only | same for the production URL only |
| Sign-up | Off | Off |
| Confirm email, secure password/email change | On | On |
| Password | min 10, lower+upper+digits | same |
| Templates | Invite: `supabase/templates/invite.html`; Reset password: `supabase/templates/recovery.html` (subjects in `ENVIRONMENT_CONFIGURATION.md` §3) | same |
| SMTP | `smtp.resend.com`, port `465`, user `resend`, password = a **staging** Resend API key | separate **production** key |
| Sender | `no-reply@mail.<domain>` (verified in Resend: add exactly the DNS records Resend shows — SPF and DKIM; DMARC recommended) | same domain |
| Email rate limit | low (custom SMTP starts at 30/hour) | ≤ Resend's 100/day |

A domain you control is required for Resend (it does not send from shared domains); the app itself can run on the free
`*.netlify.app` address. Without a domain, Supabase's built-in email only reaches the project's team members at
2 emails/hour — not usable for invitations.

First admin per project: Dashboard → Users → Invite (redirect `<site>/en/auth/confirm`), set the password from the email,
then SQL editor `select private.bootstrap_first_admin('<email>');` (runs once).
**Not tested yet against a hosted project:** invitation and reset emails, links on the real domain — part of §11.

## 9. Netlify setup (🟠)

1. Netlify → Add new project → import the private GitHub repo (grant access to that repo only).
2. Build settings come from `netlify.toml`; Node from `.nvmrc`. Do not add the Next.js plugin by hand.
3. Site configuration → Environment variables: the three variables, scoped **Production** = prod values and
   **Branch deploys** (branch `staging`) = staging values; mark `SUPABASE_SECRET_KEY` as containing secrets.
4. Branch deploys: enable for `staging` only. Deploy previews: off (saves credits; enable later if wanted).
5. Domain (optional): `crm.<domain>` → HTTPS is provisioned automatically. Usage alerts: watch Team → Usage.
Rollback: Deploys → pick the previous published deploy → "Publish deploy" (database unaffected).

## 10. Security smoke tests (staging, then production)

`DEPLOYMENT_RUNBOOK.md` §9 lines 1–14, plus on the Netlify URL:
* `curl -sI <url>/en/login` and `curl -sI <url>/en` (a redirect): both show `X-Frame-Options: DENY`,
  `Content-Security-Policy: frame-ancestors 'none'…`, `Strict-Transport-Security`; `http://` redirects to `https://`.
* Signed out: `/en`, `/en/clients`, `/en/tasks/<id>` redirect to login without page content.
* Member: no client contact details, no Team administration, no admin queues; a guessed task URL of someone else → 404.
* Browser dev tools → Sources: search the JS for `sb_secret_` → nothing.

## 11. Device and language verification (staging)

Desktop (1280 px) and phone (390 px; a real iPhone/Android if the team uses them), **English and Arabic**: sign-in,
My Work, a task (Next step bar), Clients, Sales tabs, Settings → Appearance; light and dark themes; the logo shows in the
header and on the sign-in page; no sideways scrolling; Arabic mirrors (menu opens from the right).

## 12. Upgrade triggers

Move production to **Supabase Pro** (~$25/month) when any is true: real client data is in use and a day of lost work
would hurt; the project paused once unexpectedly; the database passes ~350 MB or egress ~3.5 GB/month; you need
automatic daily backups (7 days) or point-in-time recovery. Move hosting to **Netlify Personal/Pro** (or the Vercel Pro
plan in `STAGING_LAUNCH_PLAN.md`) when usage passes ~200 credits in a month, a pause happened, or the commercial-use terms
require it. Upgrade Resend when 100 emails/day is close.

## 13. Local verification done for this plan (26 Oct 2026, commit after `5907c63`)

* `npm run backup:drill` (local rehearsal with synthetic business data: users, a converted client with private contacts,
  a project, a delivered and a blocked task with history, follow-ups): **20/20** — data loads in one transaction; all
  49 tables identical row for row (incl. `auth.users`, `auth.identities`); schema/grants/policies identical to the source;
  auth triggers work; an existing user signs in with the old password; admin reads private contacts; member cannot;
  drill stack and temporary files removed.
* The administrator's chain on a local rehearsal: `npm run backup -- --local` (49 tables, manifest, 3 files; retention
  `--keep 1` removed the older backup) → `npm run backup:verify` on `full.dump` (complete, 9/9 required tables) →
  `npm run backup:drill -- --data <that data.sql>`: **11/11** (load, counts, row-for-row equality, auth triggers, RLS,
  fresh sign-up; the source-comparison and sign-in checks need `--from-local` or `DRILL_EMAIL`/`DRILL_PASSWORD`).
  Test backups deleted afterwards.
* Confirmed gap: the standard `schema.sql` contains none of the `auth.users` triggers (that is why schema comes from
  the migrations).
* Not done: anything against Netlify or a hosted Supabase project; real email.

## 14. Readiness conditions

**READY FOR FREE STAGING** (now): repo prepared, configuration added, backup + restore procedure proven locally.

**READY FOR A LIMITED INTERNAL PILOT** (team only, synthetic or non-sensitive data) when all are true:
1. Staging passes `STAGING_LAUNCH_PLAN.md` §15 on Netlify (incl. headers after middleware, invitations and reset emails
   via Resend, phone + desktop, EN + AR).
2. Production project created, migrated, first admin bootstrapped, smoke test passed.
3. Netlify commercial-use terms confirmed acceptable for an agency.

**READY FOR REAL CLIENT DATA** when, additionally:
4. A backup of the **production** project has been taken with `npm run backup` and **restored successfully with
   `npm run backup:drill -- --data …`** (proves the procedure on the real project, its CLI and Postgres versions).
5. A backup routine is running (daily on working days) with encrypted off-repo storage, and the owner accepts that on
   Supabase Free up to one day of work can be lost (or production is upgraded to Pro).
6. Someone checks once a week that the project is active and the latest backup exists (Free projects pause after a week
   of inactivity, e.g. holidays).

Until 4–6 are met, **using real client data is blocked**.

## 15. Approvals needed (none given yet)

| # | Action | Type |
|---|---|---|
| F1 | Create the private GitHub repo and push | 🔴 |
| F2 | Create Netlify site, Supabase staging + production projects, Resend account; DNS records for `mail.` (and `crm.`) | 🟠 |
| F3 | Contact the existing hosted Supabase project (inspect, back up) — if it is to be reused | 🟡 |
| F4 | `db push` to staging; deploy staging | 🔴 |
| F5 | Staging passed (sign-off) | — |
| F6 | `db push` to production; production variables; deploy | 🔴 |
| F7 | First production backup + restore drill; backup routine started → real client data allowed | 🟡/🟢 |
