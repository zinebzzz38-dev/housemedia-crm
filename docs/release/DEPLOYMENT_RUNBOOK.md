# Deployment runbook

For the developer or operator responsible for the release. Follow it in order and stop at the first failure.

Every step is marked:

* 🟢 **LOCAL**: safe on your machine, no remote effect;
* 🟡 **REMOTE READ**: reads the hosted project, changes nothing;
* 🔴 **REMOTE CHANGE**: changes the hosted project or the live site. Run it only with the product owner's explicit
  go-ahead, after the steps before it have passed.

None of the remote steps has been run as part of the release preparation. The current state of the hosted Supabase
project (which migrations it has, whether the first admin exists) is **unknown**, and step 3 finds out.

## 0. Prerequisites

* Node.js ≥ 20.9, npm, Docker Desktop, Git; this repository at the release commit (`git log -1`).
* Access to the Supabase project (Dashboard role that can change Auth settings and run SQL) and a Supabase access
  token for the CLI (`npx supabase login`).
* The chosen host for the Next.js app (see `ENVIRONMENT_CONFIGURATION.md` §2) and the production domain with HTTPS.
* A real SMTP account for Auth emails.
* Two people available for the smoke test: the administrator and one team member (designer or video editor).

## 1. 🟢 Verify the release locally

```bash
npm ci
npx supabase start
npm run typecheck && npm run lint
npm run test:db               # pgTAP on a throwaway database (411 checks)
npm run test:db:concurrency   # multi-session races
npm run test:db:upgrade       # upgrade of a populated pre-delivery database + rollback rehearsal
npm run build:local && npm run start:local     # leave running in a second terminal
npm run test:e2e:auth && npm run test:e2e:delivery-api && npm run test:e2e:security
npm run test:e2e:app          # Edge; E2E_BROWSER_CHANNEL=chrome for Chrome
npm audit
```

All must pass. `docs/release/PRODUCTION_READINESS_REPORT.md` records the last results.

## 2. 🟡 Review the migrations

Ordered manifest (applied by `supabase db push` in this order, each in its own transaction):

| # | File | Adds |
|---|---|---|
| 1–7 | `20261018120000` … `20261018120600` | foundation, accounts, roles, invitations, auth helpers and guards, RLS, first-admin bootstrap |
| 8–11 | `20261019120000` … `20261019130000` | default function privileges, profile visibility, trusted-session allow-list, invitation role |
| 12 | `20261019130100_leads_pipeline_follow_ups.sql` | leads, pipeline, follow-ups, history |
| 13 | `20261025120000_delivery_clients.sql` | D-1: clients, client_private, lead → client conversion; enum value `converted_to_client` (irreversible) |
| 14 | `20261025130000_delivery_projects_tasks.sql` | D-2: projects, tasks, links, task history, access helpers |
| 15 | `20261025140000_delivery_review_flow.sql` | D-3: review / client decision / delivery / reopen / cancel / blocker actions |

13–15 only add objects; they change no existing table, row, function or policy (proved by `test:db:upgrade`).

## 3. 🟡 Inspect the hosted project

```bash
npx supabase link --project-ref <project-ref>     # stores the link locally; asks for the database password
npx supabase migration list                       # Local vs Remote columns
```

Read the **Remote** column:

* **None applied** → a fresh project: all 15 will be pushed; the first admin is created in step 8.
* **1–12 applied, 13–15 missing** → the expected upgrade.
* **Anything else** (a version missing in the middle, unknown versions, 13–15 already present) → **stop**: the
  remote has drifted. Compare with `npx supabase db diff --linked` (read-only), and resolve it before continuing.

Also check in the SQL editor (read-only): `select count(*) from auth.users; select count(*) from public.leads;` (if the
tables exist), and note the numbers; they are compared after the migration.

## 4. 🟡 Back up and verify

Follow `BACKUP_AND_RECOVERY.md` §2–3: take a `pg_dump` custom archive, then `npm run backup:verify -- <file>` must
print `RESULT: readable and complete`. Note the time of the latest automatic backup in the Dashboard. **No backup, no
migration.**

## 5. Staging (strongly recommended before production)

The detailed, executable version of this section is `STAGING_LAUNCH_PLAN.md`.

There is no staging environment today. To create one, which needs the product owner's approval because it may add a
project to the Supabase organisation and possibly cost money:

1. 🔴 Create a separate Supabase project ("housemedia-staging"); configure Auth exactly as in
   `ENVIRONMENT_CONFIGURATION.md` §3 with the staging domain or preview URL.
2. 🔴 `npx supabase link --project-ref <staging-ref>` then `npx supabase db push` (all 15 migrations).
3. 🔴 Rehearse the upgrade with **synthetic data only**: push the 12 pre-delivery migrations from commit `9f1febb`,
   add test data, then push the delivery migrations (`STAGING_LAUNCH_PLAN.md` §6.5). Do not restore production backups
   into staging: they contain real client contact data.
4. 🔴 Deploy the app to a preview URL with the staging variables; run the smoke tests in step 9 there.
5. Re-link the CLI to production (`npx supabase link --project-ref <prod-ref>`) and confirm with
   `npx supabase migration list` that you are looking at production before step 6.

The automated suites cannot run against a hosted project (they refuse anything but Supabase Local, by design);
staging verification is the manual smoke test.

## 6. 🔴 Apply the migrations to production

```bash
npx supabase db push --dry-run     # 🟡 lists exactly what would be applied: must be the expected files only
npx supabase db push               # 🔴 applies them
npx supabase migration list        # 🟡 Remote now shows all 15
```

Then in the SQL editor (read-only checks):

```sql
select count(*) from auth.users;          -- same as step 3
select count(*) from public.leads;        -- same as step 3
select count(*) from public.clients;      -- 0: nothing is created automatically
select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1;  -- all true
select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute');   -- 0
```

If `db push` fails: the failing migration was rolled back by its transaction. Read the error, do not edit an applied
migration, and see `BACKUP_AND_RECOVERY.md` §4.

## 7. 🔴 Configure Auth and the host

* Dashboard settings from `ENVIRONMENT_CONFIGURATION.md` §3 (Site URL, redirect URLs, sign-up off, password rules,
  both email templates, custom SMTP).
* Host environment variables from §1, secret key marked secret. Build and deploy the release commit
  (`npm ci && npm run build`, `npm start`).

## 8. 🔴 First administrator (fresh project only)

If step 3 showed no admin yet: Dashboard → Authentication → Users → **Invite user** (owner's email); the owner opens
the email, sets a password; then in the SQL editor: `select private.bootstrap_first_admin('<owner email>');`. It runs
only once. The owner invites the designer and the video editor from **Settings → Team**.

## 9. Smoke tests (staging first, then production)

Use real team accounts; use an obviously named test lead ("ZZ Smoke test") and archive it afterwards.

**Authentication**
1. Signed out, open `/en` → redirected to `/en/login`. Wrong password → "The email or password is incorrect."
2. Sign in as the admin → My Work. Sign out → `/en/leads` redirects to login.
3. "Forgot your password?" with the member's address → email arrives; its link is on **your** domain; set a new
   password; the old link no longer works.
4. Response headers of any page contain `X-Frame-Options: DENY` and `Content-Security-Policy: frame-ancestors 'none'`
   (browser dev tools → Network).

**Client conversion**
5. Create the test lead, move it to **Won**, **Confirm contract**, then **Create client** → "Client created." A second
   click on the lead shows **Open client** (no duplicate).
6. Sign in as the member: the client is not visible yet (no task). Contact details never appear for the member.

**Projects and tasks**
7. As admin: on the client, **New project** → **Add task** assigned to the member, with a due date.
8. As member: My Work lists the task; open it; **Start working** → **Submit for review**.
9. As admin: **Request changes** with a note. As member: the task shows "Changes requested · Internal" and the note;
   **Mark as blocked** / **Clear blocker**; **Resume work** → **Submit for review**.

**Review, delivery and reopen**
10. As admin: **Approve and send to client** → **Record client approval** (note: who approved and how).
11. As member: **Mark delivered** with an `https://` link → the Final file card shows it. An invalid link is refused.
12. As admin: **Reopen** (Client, with a reason) → task back to Changes requested; the earlier final link is kept as a
    previous delivery; history lists every step.
13. **Cancel task** with a reason. On the client, **Archive** is refused while the project is still active; set the
    project to Completed or Cancelled, then archiving succeeds (and **Restore** brings the client back).

**Sales**
14. Sales overview figures load; Leads, Pipeline and Follow-ups open from the Sales tabs.

Record pass/fail for each line. Any failure in 1–4 or 6 (security) means roll back the app (step 11) immediately.

## 10. Post-deployment verification (first week)

* Day 1: re-run smoke tests 1, 2, 8 and 11 with the real team; check the host's server logs for errors (an error page
  shows a "Reference" code that matches the log entry).
* Confirm the automatic Supabase backups appear in the Dashboard; take a manual backup after the first week of use.
* Ask the team to report anything that looks wrong (see the "When something goes wrong" section of the user guide).

## 11. Rolling back

* **Application**: redeploy the previous build; the database stays as it is (the older app ignores the new tables).
* **Database**: see `BACKUP_AND_RECOVERY.md` §4 (restore the backup, or the guarded rollback script). Deploy the older
  app first.
* Never edit or delete files in `supabase/migrations/` that have been applied anywhere.
