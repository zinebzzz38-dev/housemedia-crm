# Staging launch plan

For the administrator (product owner) and the responsible developer. It turns the readiness verdict **READY FOR
STAGING** into an executable sequence. Nothing in this plan has been executed: no account was created, nothing was
pushed or deployed, and no hosted Supabase project was contacted while preparing it.

Every step is marked:

* 🟢 **LOCAL**: your machine only;
* 🟡 **REMOTE READ**: reads a hosted service, changes nothing;
* 🟠 **CREATE / CONFIGURE**: creates an account, project or setting with an external provider (may cost money);
* 🔴 **DATABASE / DEPLOY CHANGE**: changes a hosted database or a live site.

🟠 and 🔴 steps need the explicit approvals listed in §16. 🟡 steps against the **production** Supabase project also
need approval, because they contact it.

State verified for this plan (local, 25 Oct 2026): branch `main`, clean working tree, no git remote, 15 migrations,
Node 24.12, Supabase CLI 2.119.0, Next.js 16.4.2. The app reads exactly three environment variables (§5).

---

## 1. Recommended architecture

**Vercel Pro (app) + Supabase Pro (production database) + a separate free Supabase organisation for staging + Resend
(SMTP) + a private GitHub repository + your own domain.**

```
GitHub (private repo) ──push──▶ Vercel project "housemedia-crm"
                                   ├─ Production  (branch main)     → https://crm.<domain>      → Supabase PROD    (Pro org)
                                   └─ Preview     (branch staging)  → https://staging.<domain>  → Supabase STAGING (Free org)
Supabase Auth (both projects) ──SMTP──▶ Resend (verified sending subdomain, e.g. mail.<domain>)
```

### Options compared

| | **A. Vercel Pro** (recommended) | B. Render web service | C. Netlify Pro |
|---|---|---|---|
| Monthly base | **$20** per developer seat (1 seat), includes **$20 usage credit**; viewer seats unlimited [confirmed] | lowest paid instance about **$7** [third-party figure, *not confirmed* on Render's site]; free instances "Do not use them for production" [confirmed] | **$20**/month, 3,000 credits included [confirmed] |
| Commercial use | Hobby (free) is "for personal, non-commercial use" → **Pro required** [confirmed] | paid instances: allowed | free plan terms not stated on the pricing page |
| Next.js 16 fit | Native host of Next.js; Cache Components, proxy, Server Actions supported by the framework's own platform | Runs `next start` as a plain Node server: full compatibility, but no CDN integration by default | Through Netlify's Next.js adapter; support for Cache Components / partial prefetching **not verified** → risk |
| Complexity | Lowest: import repo, set env vars, done | Low-medium: define build/start commands, instance, health check | Low-medium, adapter-dependent |
| Secrets | Project → Settings → Environment Variables, scoped Production / Preview (per branch) / Development; marked *Sensitive* | Service environment variables / secret files | Site environment variables, scoped by context |
| Deploys / rollback | Every push deploys; **Instant Rollback** on all plans [confirmed]; previews per branch | Deploy on push; roll back to an earlier deploy from the dashboard | Deploy on push; publish an earlier deploy |
| Staging protection | **Vercel Authentication** on preview/staging URLs, no add-on cost [confirmed]; password protection is $20/project/month (not needed) | none built in (the app's own login still applies) | password protection on paid plans |
| Limitations | Usage beyond the credit is metered (1 TB transfer incl., function CPU/invocations metered); default on-demand budget $200 with alerts and optional hard stop [confirmed] | single region instance; you size it; cold starts on free | credit-based usage; adapter lag behind Next releases |
| Fit for a 3-person agency | **Yes**: least operations, safe previews, one-click rollback | Yes, cheapest, more hands-on | Possible, but compatibility risk with this Next version |

**Why A:** the app relies on Next.js 16 features (Cache Components, `proxy.ts`, partial prefetching) whose reference
platform is Vercel; previews give a protected staging URL from a `staging` branch; rollback is one click; secrets are
scoped per environment so staging can never receive production keys by accident.

## 2. Cost estimate

| Item | Monthly | Status |
|---|---|---|
| Vercel Pro, 1 developer seat (incl. $20 usage credit) | $20 | confirmed (vercel.com/pricing) |
| Supabase Pro for production (incl. $10 compute credit = one Micro instance; daily backups kept 7 days) | $25 | confirmed (supabase.com/pricing: "from $25/month") |
| Supabase staging project in a separate **Free** organisation | $0 | confirmed plan exists; Free projects pause after 1 week of inactivity, no automatic backups, max 2 free projects per owner |
| Resend Free (3,000 emails/month, 100/day, SMTP included) | $0 | confirmed (resend.com/pricing) |
| GitHub private repository | $0 | **not re-verified today** (GitHub Free includes private repositories) |
| **Total, confirmed items** | **$45 / month → $540 / year** | |
| Domain name | ≈ $10–20 / year | **estimate**, registrar dependent; $0 if you already own one |

Not included (usage-based or optional):

* Vercel usage above the included $20 credit (expected to stay within it at this team's volume; this is an estimate).
* Supabase usage beyond Pro quotas (the spend cap is on by default), and Point-in-time recovery ($100/month per
  7 days of retention; optional).
* Staging on Pro instead of Free: +$10/month (extra Micro compute in the Pro organisation).
* Resend Pro ($20/month for 50,000 emails) only if more than 100 emails/day are ever needed.
* Taxes/VAT and currency conversion.

## 3. Accounts and prerequisites (administrator arranges)

| Need | Who | Notes |
|---|---|---|
| GitHub account (or organisation) for the agency | Admin | Owner of the private repo; developer gets write access |
| Vercel account, **Pro** team | Admin (billing) | Developer seat for the developer; free Viewer seats for testers if staging is protected |
| Supabase organisation for production on **Pro** | Admin (billing) | Holds the existing hosted project (identify it, §6.1) |
| Second Supabase organisation on **Free** | Admin | Holds the staging project |
| Domain | Admin | DNS access for `crm.`, `staging.` and the email subdomain |
| Resend account | Admin | One verified sending subdomain; API keys created per environment |
| Sender address | Admin | e.g. `no-reply@mail.<domain>`, a monitored reply-to |
| Two testers | Admin | The admin plus one designer or video editor, with real mailboxes |

The administrator supplies the values; the developer never needs them pasted into chats, tickets or files.

## 4. Private Git repository

Verified locally: no remote configured; 11 commits on `main`; working tree clean; 142 tracked files. Ignored and never
tracked: `.env.local` (points at the hosted project), `.env*` except `.env.example` (no values), `.next/`,
`node_modules/`, `*.tsbuildinfo`, `/backups/`, `*.dump`, `supabase/.temp/` (link state), `.claude/settings.local.json`.
Whole-history scan: no keys (`sb_secret_`, `sb_publishable_`), JWTs, private keys, database URLs or the hosted project
reference in any commit. Commits are authored as `zeynebbaa52-coder <zeynebbaa52@gmail.com>`; that email becomes
visible to repository collaborators.

🟠 Create an **empty private** repository on GitHub (no README, no licence, no .gitignore, so nothing conflicts).

🟢 Re-check immediately before pushing (each must print nothing / pass):

```bash
git status --short                                   # nothing to commit
git ls-files | grep -iE '(^|/)\.env($|\.)' | grep -v '^\.env\.example$'   # nothing
git ls-files | grep -iE '\.(dump|pem|key|sqlite|db)$|^backups/|^\.next/|node_modules/|supabase/\.temp/'   # nothing
git log -p --all | grep -cE 'sb_secret_[A-Za-z0-9_-]{10,}|sb_publishable_[A-Za-z0-9_-]{10,}|eyJhbGciOi[A-Za-z0-9_-]{20,}\.|BEGIN [A-Z ]*PRIVATE KEY|postgres(ql)?://[^ @]*:[^ @]*@'   # 0
```

🔴 Publish (only after the destination is approved; replace the placeholder with the real repo URL):

```bash
git remote add origin https://github.com/<owner>/<repo>.git
git remote -v                                        # check the URL once more
git push -u origin main                              # full history, no force; nothing is rewritten
git switch -c staging && git push -u origin staging  # the branch Vercel deploys as staging
git switch main
```

Then 🟠 on GitHub: protect `main` (no force-push, no deletion); keep the repo private.

## 5. Environment variables

The application reads exactly these three (search of `src/`, `scripts/`, `e2e/`, `supabase/tests/`):

| Name | Public / server-only | Local | Staging (Vercel *Preview*, branch `staging`) | Production (Vercel *Production*) | Value from |
|---|---|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | public (inlined at build) | injected by `npm run *:local` from `supabase status` | staging project URL | production project URL | Supabase → Project Settings → Data API |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | public (inlined at build) | injected by `*:local` | staging publishable key | production publishable key | Supabase → Project Settings → API Keys |
| `SUPABASE_SECRET_KEY` | **server-only, secret** (invitations only) | injected by `*:local` | staging secret key, **Sensitive** | production secret key, **Sensitive** | Supabase → Project Settings → API Keys |

Test-only (never set on Vercel): `E2E_BASE_URL`, `E2E_BROWSER_CHANNEL`.

Rules:
* **Staging and production get their own keys from their own project.** Never copy a production value into the
  Preview scope. Scope staging values to the `staging` branch only, so other previews do not get them.
* Changing a `NEXT_PUBLIC_*` value requires a **redeploy** (it is compiled in).
* The SMTP key lives in **Supabase** (Auth → SMTP), not in Vercel.

Safe validation (no value displayed):
* After a deploy, open the site: a 503 page "the server is not configured" means a public variable is missing.
* Settings → Team → send an invitation: "invitation email unavailable" means `SUPABASE_SECRET_KEY` is missing.
* In the browser, View Source / DevTools → search the loaded JavaScript for `sb_secret_`: must find nothing.
* Never print variables in build logs; Vercel shows *Sensitive* values to no one after saving.

## 6. Staging database preparation

### 6.1 Identify the production project (🟡, needs approval to contact it)
* The admin confirms which hosted project is production (name and region in the Supabase Dashboard; its reference is
  the subdomain of the Project URL). Write it in the release log, not in git.
* `.env.local` in the developer's working copy points at a hosted project: confirm it is the same one; do not use it
  for anything else.

### 6.2 Review production migration history (🟡, approved read-only, at release time)
```bash
npx supabase link --project-ref <PROD_REF>     # writes supabase/.temp (git-ignored); asks for the DB password
npx supabase migration list                    # read-only: Local vs Remote
```
Expected: Remote shows none, or exactly `20261018120000 … 20261019130100` (12). Anything else = drift → stop
(`DEPLOYMENT_RUNBOOK.md` §3).

### 6.3 Backup and verify (🟡)
`BACKUP_AND_RECOVERY.md` §2–3; `npm run backup:verify -- <file>` must print `RESULT: readable and complete`. The
backup stays in encrypted storage. **It is not restored into staging** (it contains real client data).

### 6.4 Create the staging project (🟠)
New organisation "HouseMedia Staging" (Free) → New project "housemedia-staging", same region as production, strong
database password stored in the admin's password manager.

### 6.5 Apply migrations to staging (🔴 staging only), as an upgrade rehearsal
The production upgrade path is "12 pre-delivery migrations already applied, then D-1 … D-3". Commit `9f1febb`
contains exactly those 12 migrations, byte-identical to the current files (verified). Rehearse that path:

```bash
git worktree add ../housemedia-predelivery 9f1febb        # 🟢 separate checkout; main stays untouched
cd ../housemedia-predelivery
npx supabase link --project-ref <STAGING_REF>             # 🟡 check the printed project name is STAGING
npx supabase db push --dry-run                            # 🟡 must list the 12 pre-delivery files only
npx supabase db push                                      # 🔴 staging
cd ../housemedia-crm && git worktree remove ../housemedia-predelivery
```

Create **synthetic** data on staging (never production data): bootstrap the admin (§8.4), invite the test member,
create ~10 test leads in different stages (two Won + contract confirmed), a few follow-ups. Note
`select count(*) from public.leads; select count(*) from auth.users;`.

Then the delivery migrations:
```bash
npx supabase link --project-ref <STAGING_REF>             # in the main checkout
npx supabase migration list                               # 🟡 Remote = the 12; Local = 15
npx supabase db push --dry-run                            # 🟡 must list exactly 20261025120000, …130000, …140000
npx supabase db push                                      # 🔴 staging
npx supabase migration list                               # 🟡 Remote = 15
```

If production turns out to be empty (no migrations), staging can instead receive all 15 at once.

## 7. Migration verification on staging (🟡, SQL editor of STAGING)

```sql
-- data untouched by the upgrade (compare with the counts noted before)
select count(*) from auth.users;  select count(*) from public.leads;  select count(*) from public.follow_ups;
select count(*) from public.clients;                                   -- 0: nothing created automatically
-- RLS on every public table
select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity;   -- no rows
-- no public function callable anonymously; definer functions locked down
select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute');   -- no rows
select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname in ('public','private') and p.prosecdef and coalesce(array_to_string(p.proconfig, ','), '') not like '%search_path=%';  -- no rows
select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef;   -- 0
-- anon has no table privileges
select table_name from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public';   -- no rows
```

Also Dashboard → Project Settings → Data API: exposed schemas must not include `private`.

## 8. Authentication and email (staging)

### 8.1 Resend (🟠)
1. Add a **subdomain** for sending (Resend recommends subdomains), e.g. `mail.<domain>`.
2. Add exactly the DNS records Resend displays for it (SPF and DKIM records; Resend's Domains page shows names and
   values). Wait for "Verified". Optional, recommended: a DMARC record for the domain.
3. Create an API key **for staging** (sending access, this domain only). A separate key for production later.

### 8.2 Supabase STAGING → Authentication (🟠)

| Setting | Value |
|---|---|
| Site URL | `https://staging.<domain>` |
| Redirect URLs | `https://staging.<domain>/en/auth/**`, `https://staging.<domain>/ar/auth/**` (nothing else) |
| Allow new users to sign up | **Off** |
| Confirm email; secure password change; email change confirmation | **On** |
| Password | min length 10; lowercase, uppercase letters and digits |
| Email OTP / link expiry | 3600 s |
| SMTP | Host `smtp.resend.com`, port `465`, username `resend`, password = the staging Resend API key; sender `no-reply@mail.<domain>`, name "HouseMedia CRM (staging)" |
| Rate limits → emails per hour | keep low (custom SMTP starts at 30/hour) |
| Templates | *Invite user*: subject "You have been invited to HouseMedia CRM", body `supabase/templates/invite.html`. *Reset password*: subject "Reset your HouseMedia CRM password", body `supabase/templates/recovery.html` |

Note: the free organisation is expected to allow custom SMTP; if the Dashboard does not offer it, create staging in
the Pro organisation instead (+$10/month).

### 8.3 Behaviour to expect (implemented in the app)
* **No public sign-up**; accounts only through *Settings → Team → Send invitation*. The invite link goes to
  `/{locale}/auth/confirm` (built from the request host; Supabase only accepts it if it matches the redirect list).
* **Password reset**: `/forgot-password` → same neutral message for any address → email link built from the **Site
  URL** → `/{locale}/auth/confirm?type=recovery` → set a new password. Single use; one-hour expiry.
* Deactivated accounts can sign in at the Auth level but see only the "deactivated" page and no data.

### 8.4 First administrator on staging (🔴 staging)
Dashboard → Authentication → Users → **Invite user** (admin's real address; redirect URL
`https://staging.<domain>/en/auth/confirm`) → open the email, set a password → SQL editor:
`select private.bootstrap_first_admin('<admin email>');` (runs once per project).

## 9. Deployment (staging)

1. 🟠 Vercel → Add New Project → import the GitHub repo. Framework: Next.js. Build command `npm run build` (default),
   install `npm ci`, Node.js version ≥ 20.9 (`package.json` `engines`; 24.x matches development).
2. 🟠 Environment variables (§5): the three staging values in **Preview**, scoped to branch `staging`; mark
   `SUPABASE_SECRET_KEY` *Sensitive*. Leave **Production** empty until production approval.
3. 🟠 Domains: add `staging.<domain>` and assign it to the `staging` branch; add the CNAME Vercel shows at your DNS.
4. 🟠 Deployment Protection: *Standard Protection* with *Vercel Authentication* keeps staging private (testers need a
   free Viewer seat), or leave it off: the app's own login still guards all data. Decide before inviting testers.
5. 🔴 Push to `staging` (or redeploy) → wait for "Ready" → open `https://staging.<domain>/en` → redirected to login.
6. 🟡 `curl -sI https://staging.<domain>/en/login` shows `X-Frame-Options: DENY`,
   `Content-Security-Policy: frame-ancestors 'none'…`, `Strict-Transport-Security`, and no `X-Powered-By`.

Do **not** add a production domain or production variables during staging.

## 10. Required database and API tests

🟢 Local, on the exact commit being deployed (Supabase Local + `npm run start:local` running):

| Command | Must be |
|---|---|
| `npm run typecheck` / `npm run lint` | pass |
| `npm run test:db` | 411/411 |
| `npm run test:db:concurrency` | 45/45 |
| `npm run test:db:upgrade` | 15/15 |
| `npm run test:e2e:auth` | 28/28 |
| `npm run test:e2e:delivery-api` | 49/49 |
| `npm run test:e2e:security` | 25/25 |
| `npm audit` | 0 high/critical |

🟡 On staging: the SQL checks in §7. (The automated suites deliberately refuse any non-local Supabase, so on staging
they are replaced by §7 and the smoke tests in §12.)

## 11. Required browser tests

🟢 Local: `npm run test:e2e:app` (Edge) **and** `E2E_BROWSER_CHANNEL=chrome npm run test:e2e:app`: 106/106 each.

🔴/manual on staging, on real devices: Chrome or Edge on desktop; Safari on an iPhone and Chrome on Android if the
team uses them (not automated anywhere yet). Check at 390 px wide: My Work, a task page ("Next step" button at the
bottom), Settings → Team, Leads; English and Arabic.

## 12. Smoke tests on staging (admin + one member)

Run `DEPLOYMENT_RUNBOOK.md` §9 (lines 1–14) on `https://staging.<domain>`, plus:

* **Real email**: the invitation and the reset email arrive in the inbox (not spam), from `mail.<domain>`, with links
  on `staging.<domain>`; a used reset link is refused ("This link is invalid or has expired").
* **Member boundaries**: the member never sees client contact details, Settings → Team administration, the admin
  queues on My Work, or tasks of others.
* **Deactivation**: deactivate the test member; their open session lands on "Your account has been deactivated".
* **Error page**: not forced; if one appears, note its Reference and find it in Vercel → Logs.

Record every line as pass/fail with date and tester in the release log.

## 13. Backup verification

* 🟡 Take a `pg_dump` of **staging** after the smoke test and run `npm run backup:verify -- <file>` → complete, delivery
  tables present. This rehearses the production backup procedure end to end.
* Free projects have no automatic backups; production (Pro) keeps daily backups for 7 days: confirm they are listed in
  Dashboard → Database → Backups before the production release.

## 14. Rollback procedure

* **App (staging or production):** Vercel → Deployments → previous "Ready" deployment → **Instant Rollback**. The
  database is unaffected; the older app ignores the newer tables.
* **Staging database:** it holds synthetic data only. Simplest: delete and recreate the staging project and repeat §6.4
  to §6.5. Rehearse `docs/release/delivery-rollback.sql` there once if wanted (it refuses to run without the
  confirmation setting).
* **Production database:** `BACKUP_AND_RECOVERY.md` §4 (restore, or the guarded rollback script; fix forward if real
  delivery data exists).

## 15. Staging pass criteria

Staging **passes** only if all of these are true:

1. §10 and §11 local suites pass on the deployed commit (exact numbers above).
2. §6.5 dry runs listed exactly the expected files; `migration list` shows 15 on staging.
3. All §7 checks return the expected results; lead/user counts unchanged by the upgrade.
4. Every §12 line passes, including real email delivery for both templates, and the member boundaries.
5. Security headers present on the staging domain (§9 step 6).
6. Staging backup verified (§13).
7. No unexplained errors in Vercel logs during the test window.

Any failure in the security items (§12 member boundaries, headers, sign-up off, private schema not exposed) →
staging **fails**: fix locally, re-run §10–11, redeploy, repeat §12.

## 16. Approvals required

| # | Approval | By | Before |
|---|---|---|---|
| A1 | Budget: Vercel Pro, Supabase Pro, domain (and optional extras in §2) | Admin | creating paid accounts |
| A2 | Repository destination (owner, name, private) and the push | Admin | §4 publish |
| A3 | Create the Supabase staging organisation/project and Resend; DNS changes for `staging.` and `mail.` | Admin | §6.4, §8.1, §9 |
| A4 | Deploy to staging and invite the test member | Admin | §9 step 5 |
| A5 | **Contact production** for read-only checks (`link`, `migration list`) and the backup | Admin | §6.2, §6.3 |
| A6 | **Staging passed** (§15 signed off with the results) | Admin + Developer | any production step |
| A7 | Production change window: `db push` to production, production Auth/SMTP settings, production variables, `crm.` domain | Admin | `DEPLOYMENT_RUNBOOK.md` §6–9 |

Production then follows `RELEASE_CHECKLIST.md` with the production values (own Resend key, own Supabase keys,
Site URL `https://crm.<domain>`).
