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

## 2. Taking a backup (before every migration or release, and on a schedule)

Remote action: reads the production database. Use the Session pooler connection string from Dashboard → **Connect**
with the database password; it goes into an environment variable for one session and is never printed.

```powershell
$env:SUPABASE_DB_URL = Read-Host -MaskInput "Session pooler connection string"
npm run backup -- --out D:\HouseMediaBackups      # data.sql, schema.sql, history.sql, full.dump, manifest.json; keeps 8
Remove-Item Env:SUPABASE_DB_URL
```

* `data.sql` (Supabase's documented data-only dump, incl. `auth.users`) is what a restore loads; the schema comes from
  the repository's migrations. `schema.sql` is kept for reference only: the standard schema dump **excludes the
  `auth` schema and therefore the app's triggers on `auth.users`** — restoring from it would break invitations.
* `full.dump` is an independent `pg_dump` custom archive of the whole database (second copy).
* Paid plans also have Dashboard → Database → **Backups**; **Supabase Free has none**, so these files are the only
  recovery point there.
* Backups are refused inside the repository (except the git-ignored `backups/`). Keep them on encrypted storage: they
  contain client contact details and password hashes.

## 3. Verifying the backup is usable

```bash
npm run backup:verify -- D:\HouseMediaBackups\housemedia-<UTC>\full.dump     # archive readable and complete
npm run backup:drill -- --data D:\HouseMediaBackups\housemedia-<UTC>\data.sql # actually restores it, isolated
```

`backup:verify` only proves the archive opens and contains every CRM table and `auth.users` (`pg_restore --list`, no
database). **It does not prove a restore works.** `backup:drill` does: it restores the data into a throwaway local
Supabase stack built from the migrations and checks row-for-row equality, the auth triggers, RLS, migration history and
a fresh sign-up, then deletes everything. Proven locally (`FREE_LAUNCH_PLAN.md` §13); run it once on the first
production backup and then monthly. The full strategy and the real-recovery commands are in `FREE_LAUNCH_PLAN.md` §6.

## 4. Recovering from a failed migration

The delivery migrations were rehearsed on a populated copy (`npm run test:db:upgrade`):

* **Each migration runs in one transaction** (`supabase db push`). If one fails, its changes are rolled back
  automatically and nothing needs repairing; the history shows the last migration that succeeded. Fix the cause and
  push again.
* They **only add** objects (new tables, types, functions, policies). No existing table, row, function or policy is
  changed; the test proves leads, follow-ups, accounts and history are byte-for-byte identical afterwards.

If the migrations succeeded but the release must be undone:

1. **Nothing was entered in the new screens yet** → run the rollback script below, or restore the §2 backup into a
   **new** project (`FREE_LAUNCH_PLAN.md` §6: migrations at the backup's level from `manifest.json`, then `data.sql`).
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
