# Backup and recovery

How to protect the CRM's data around a release and recover from a failed migration or deployment. No procedure can
promise zero data loss: anything entered after the last good backup can only be recovered by re-entering it.

## 1. What holds the data

All business data lives in the Supabase Postgres database:

* **Accounts:** `auth.users` (managed by Supabase Auth), `public.profiles`, `public.user_roles`, `public.account_invitations`;
* **Sales:** `leads`, `lead_collaborators`, `lead_stage_history`, `lead_activities`, `follow_ups`;
* **Delivery (D-1 … D-3):** `clients`, `client_private`, `projects`, `tasks`, `task_links`, `task_events`;
* the migration history `supabase_migrations.schema_migrations`.

The application server stores nothing; redeploying it never loses data. Files are not uploaded to the CRM (final
deliveries are links), so there is no storage bucket to back up.

## 2. Taking a backup (before every migration or release)

Remote action: reads the production database. Use the connection string from Dashboard → **Connect** (session
pooler or direct connection) with the database password; keep both out of shell history and files that are shared.

```bash
# PowerShell: $env:DB_URL = "<connection string>"    bash: read -rs DB_URL; export DB_URL
docker run --rm -e DB_URL -v "$PWD/backups:/backups" public.ecr.aws/supabase/postgres:17.11.0.002 \
  sh -c 'pg_dump "$DB_URL" --format=custom --no-owner --file=/backups/housemedia-$(date +%Y%m%d-%H%M).dump'
```

* `--format=custom` produces one compressed archive with schema, data and the `auth` schema (accounts).
* The image above is the one Supabase Local uses (PostgreSQL 17). `pg_dump` must not be older than the server.
* Also check Dashboard → Database → **Backups** for the backups your plan provides, and note the time of the latest one.
  A manual `pg_dump` immediately before the change is still required: it is the one you can restore from yourself.
* `backups/` and `*.dump` are git-ignored. Move the file to encrypted storage afterwards: it contains client contact
  details and password hashes, so treat it as confidential.

## 3. Verifying the backup is usable

```bash
npm run backup:verify -- backups/housemedia-<timestamp>.dump
```

`scripts/verify-backup.mjs` opens the archive with `pg_restore --list` (read-only, no database connection) and checks
that it contains the data of every CRM table and of `auth.users`. It reports whether the delivery tables are present
(they are absent in a backup taken before the delivery migrations; that is expected). Exit code 1 means **do not
proceed**. Tested on a dump of Supabase Local (passes) and on a corrupt file (refused).

For extra assurance, restore it into a scratch project or a throwaway local container and compare row counts
(`select count(*) from public.leads`, `auth.users`, …) with production.

## 4. Recovering from a failed migration

The delivery migrations were rehearsed on a populated copy (`npm run test:db:upgrade`):

* **Each migration runs in one transaction** (`supabase db push`). If one fails, its changes are rolled back
  automatically and nothing needs repairing; the history shows the last migration that succeeded. Fix the cause and
  push again.
* They **only add** objects (new tables, types, functions, policies). No existing table, row, function or policy is
  changed; the test proves leads, follow-ups, accounts and history are byte-for-byte identical afterwards.

If the migrations succeeded but the release must be undone:

1. **Nothing was entered in the new screens yet** → restore the backup from §2 (Dashboard restore, or `pg_restore`
   into the project with Supabase's restore guidance), or run the rollback script below.
2. **Clients, projects or tasks were already entered** → prefer fixing forward (a new migration or an app fix).
   Rolling back deletes that work.

### Emergency rollback script

`docs/release/delivery-rollback.sql` removes the delivery tables, functions and types and the three migration-history
rows. It **permanently deletes** all clients, private contact rows, projects, tasks, links and task history, and it
refuses to run unless the session first sets `housemedia.confirm_delivery_rollback = 'yes'`. Leads, follow-ups,
users, roles and invitations are untouched. It was rehearsed on a throwaway database: afterwards the schema equals the
pre-upgrade schema except for one enum value.

Run it only with a fresh backup, from the SQL editor or `psql` as the database owner:

```sql
set housemedia.confirm_delivery_rollback = 'yes';
-- then paste or \i docs/release/delivery-rollback.sql
```

Deploy the previous application version **before** running it (the current app expects the delivery tables).

## 5. Changes that cannot be rolled back automatically

* **Enum value `lead_activity_kind 'converted_to_client'`** (D-1): PostgreSQL cannot drop an enum value. It is harmless
  if left. Lead timelines keep "created a client from this lead" entries; an app version older than D-1 has no label
  for them.
* **Data entered after the backup**: restoring a backup discards it. Export or note it first.
* **Emails already sent** (invitations, password resets) cannot be recalled; revoke an invitation in Settings → Team.
* **Account and role changes** are permanent by design (no deletes), but can be reversed in the app (deactivate,
  remove a role).

## 6. Recovering from a failed application deployment

The app is stateless: redeploy the previous build (or the previous commit) and it works with the same database,
as long as the database is at the same or a newer migration level. Database changes are always deployed **before**
the application version that needs them.
