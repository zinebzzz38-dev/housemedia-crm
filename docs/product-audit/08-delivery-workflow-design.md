# 08 — Delivery workflow design (proposal, revision 4)

**Status:** design for review. **Not implemented.** No schema, permission, test or code change has been made.
**Revision 4 (2026-10-25):** lead-to-client copying moves entirely into the database (one atomic `INSERT` with
triggers), so the RPC and a direct API insert produce identical clients, private rows and history; copied columns
use the lead's constraints; conversion tests T1–T7.
**Revision 3 (2026-10-25):** closes the conversion bypass, specifies `client_private` policies per command, locks
the final-link history, makes rollback safety explicit, fixes the enum count, and records Q1–Q4 as decided.
**Addresses:** F1 (no delivery workflow), F2 (roles), F7 (navigation). Based on commit `3fee570`.

Repository facts this design relies on (verified in commit `3fee570`):
`private.is_admin()` / `has_role()` require an active account (`20261018120200`); a lead's stage cannot change
through the API once its contract is confirmed (`guard_lead_update`, `20261019130100` line 379); transaction-local
settings carry notes from an RPC to a trigger (`change_lead_stage` / `record_lead_changes`); clients may insert only
`note` activities (`lead_activities_insert_notes`); the Data API exposes only the `public` and `graphql_public`
schemas (`supabase/config.toml`); existing CRM tables grant `select` to `service_role`.

---

## 1. Goal, scope and non-goals

One place for the work that follows a signed contract, with the least possible structure:

* convert a won lead into a client **exactly once**, on every permitted path and under concurrent requests;
* organise **clients → projects → tasks** (deliverables);
* assign each task to one person, with a deadline, brief and links;
* keep feedback on the task, with its **source** (internal or client) and note;
* keep **internal review** (manager) separate from **client approval** (recorded by the manager);
* one **final delivery link** per task, with a complete, tamper-proof history;
* a focused **My Work** home screen;
* every rule enforced in the database (RLS, column privileges, guard triggers), like the sales module.

**Preserved unchanged:** leads, pipeline, follow-ups, stage history, contract confirmation, team administration,
existing roles, policies, tests and every sales metric (§10).

**Out of scope for v1:** client accounts or portal, file uploads, external integrations, notifications, time
tracking, budgets or invoices, performance analytics, advanced scheduling, task dependencies, templates.

---

## 2. Decisions

| ID | Decision | Consequence in this design |
|---|---|---|
| D1 | Only **active `admin`** users are delivery managers in v1. `project_manager` and `strategist` get no delivery-management privileges. | `private.is_delivery_manager()` = `private.is_admin()`. Sales permissions unchanged. |
| D2 | Members see client **name, city, country, public website** and the projects/tasks they work on. **Email, phone, contact person (Q2) and internal notes are manager-only.** | Sensitive fields only in `client_private` (§3.2, §5.2). |
| D3 | The manager or the **assigned owner of that task** may mark an **approved** task delivered, with a valid final link. | §4.2, §4.4. |
| D4 | Task kinds `script`, `design`, `video`, `copy`, `other`. | Enum `task_kind`. |
| D5 | **My Work** is the home screen; existing sales metrics and functions move unchanged into **Sales**. | §8, §10. |
| D6 | The manager records client approval manually; no client accounts. | Manager actions with required notes (§4). |
| Q1 | **Keep** a minimal blocker flag with a reason; **no** task dependencies. | `tasks.blocked_reason`, §4.5. |
| Q2 | The client **contact person's name is manager-only.** | `contact_name` in `client_private`. |
| Q3 | **Keep** manager approval without client review for internal assets. | Transition `internal_review → approved` (§4.2). |
| Q4 | A manager may **reopen an approved or delivered task** with a mandatory reason; all earlier approval, delivery and reopening history is kept. | §4.2, §4.7, §9.5. |

---

## 3. Data model

Each implementation step adds **its own migration** (§11). The only change to an existing object is **one**
additive enum value, `lead_activity_kind` += `converted_to_client` (step D-1). No other value is needed: standalone
clients have no lead, so nothing is written to the sales timeline for them.

```
leads (existing) ──1:0..1──► clients ──1:1──► client_private (manager-only)
                                │
                                └──1:n──► projects ──1:n──► tasks ──1:n──► task_links   (reference / draft)
                                                              └──1:n──► task_events  (history + feedback)
```

### 3.1 `clients`

| Column | Type / rule |
|---|---|
| `id` | uuid PK |
| `name` | text not null; same check as `leads.company_name` (trimmed, 1–200 chars) |
| `city` | text; same check as `leads.city` (≤100) |
| `country_code` | text; same check as `leads.country_code` (`^[A-Z]{2}$`) |
| `website` | text; same check as `leads.website` (≤500). URL normalisation (adding `https://`) stays in the server action, as for leads. |
| `source_lead_id` | uuid null, **unique**, → `leads(id)` on delete restrict. **Set only at insert; immutable afterwards** (§3.7). |

For a client linked to a lead, `name`, `city`, `country_code` and `website` are **filled by the database from the
lead** at creation (§3.7); callers cannot supply different values. The copied columns use exactly the lead's
constraints, so any value a lead can hold can be copied — a conversion can never fail because the client table is
stricter than the lead table. (Revision 3 required `http/https` on `clients.website`, which a lead website saved
without a protocol through the API would have violated; corrected here.)
| `status` | enum `client_status`: `active`, `paused`, `former` |
| `created_by` | stamped by trigger; `created_at`, `updated_at` |
| `archived_at`, `archived_by` | archive instead of delete (§6) |

### 3.2 `client_private` (manager-only; exactly one row per client)

| Column | Type / rule |
|---|---|
| `client_id` | uuid PK → `clients(id)` on delete restrict |
| `contact_name` | text; same check as `leads.contact_name` (≤200) |
| `email` | text; same check as `leads.email` (null, or ≤320 chars and `like '%_@_%'`) |
| `phone` | text; same check as `leads.phone` (≤40) |
| `notes` | text ≤5000 (internal client notes; **not** copied from the lead — sales notes stay on the lead) |
| `updated_by`, `updated_at` | stamped by trigger |

The row is created **by the database only**, in the same statement that creates the client (§3.7): filled with the
lead's `contact_name`, `email` and `phone` for a linked client, empty for a standalone client. The primary key
guarantees exactly one private row per client, and no API role ever has INSERT on this table (§5.2).

Why a separate table: **RLS filters rows, not columns.** Column privileges are granted per database role, and every
signed-in user is the same role (`authenticated`), so a column grant cannot distinguish a manager from a designer.

### 3.3 `projects`

| Column | Type / rule |
|---|---|
| `id`, `client_id` not null → `clients` | |
| `name` | text not null ≤200 |
| `brief` | text ≤10000 (visible to members working on the project) |
| `status` | enum `project_status`: `active`, `on_hold`, `completed`, `cancelled` |
| `start_date`, `due_date` | **date** (§7) |
| `created_by` stamped; `created_at`, `updated_at` | |

### 3.4 `tasks`

| Column | Type / rule |
|---|---|
| `id`, `project_id` not null → `projects` | the client is reached through the project |
| `title` | text not null ≤200 |
| `kind` | enum `task_kind` (D4) |
| `assigned_to` | → `profiles`, not null, must be an active account |
| `due_date` | **date**, optional (§7) |
| `brief` | text ≤10000 |
| `status` | enum `task_status` (§4) default `todo` |
| `changes_source` | enum `feedback_source` (`internal`, `client`); non-null exactly when `status = 'changes_requested'` |
| `blocked_reason` | text ≤500, null = not blocked (§4.5) |
| `delivery_url` | text — **the single source of the current final link** (§4.4) |
| `approved_at`, `delivered_at` | current-state stamps set by the guard; history lives in `task_events` |
| `created_by` stamped; `created_at`, `updated_at` | |

Check constraints: `(changes_source is not null) = (status = 'changes_requested')`; `status = 'delivered'` ⇒
`delivery_url is not null and delivered_at is not null`; `status in ('approved','delivered')` ⇒ `approved_at is not
null`; `delivery_url is null or (delivery_url ~ '^https?://[^\s]+$' and char_length(delivery_url) <= 2000)`.

### 3.5 `task_links` (references and drafts — never the final delivery)

`id`, `task_id`, `kind` enum (`reference`, `draft`), `label` ≤200, `url` (http/https, ≤2000), `added_by` stamped,
`added_at`, `removed_at`, `removed_by` (soft removal; rows are never deleted).

### 3.6 `task_events` (append-only history and feedback)

`id` bigint, `task_id`, `actor_id`, `kind` enum, `body` text ≤5000, `details` jsonb, `created_at`.
`actor_id` = `auth.uid()` and `created_at` = `now()`, both stamped by the database.

| `kind` | Written by | `details` / `body` |
|---|---|---|
| `comment` | user (only kind users may insert) | `body` = comment |
| `status_changed` | task trigger | `{from, to}`; `body` = note when one is required (cancel) |
| `internal_approved` | task trigger | `{from, to, client_review_skipped}` |
| `changes_requested` | task trigger | `{from, source}`; `body` = feedback (required) |
| `client_approved` | task trigger | `{from}`; `body` = who/how the client approved (required) |
| `delivered` | task trigger | `{from, url, previous_url}` (`previous_url` = link from an earlier delivery, else null) |
| `delivery_link_changed` | task trigger | `{from_url, to_url}`; `body` = reason (required) |
| `reopened` | task trigger | `{from, source, previous_url}`; `body` = reason (required) |
| `blocked` / `unblocked` | task trigger | `{reason}` / `{previous_reason}` |
| `reassigned` | task trigger | `{from, to}` |
| `links_changed` | `task_links` trigger | `{action, kind, url}` |

One event per action. Nobody has UPDATE or DELETE on `task_events`; TRUNCATE is refused by trigger.

### 3.7 Client creation rules (one enforcement point for every path)

**Principle:** the *database* performs the whole conversion — eligibility check, copying of public and private
fields, creation of the private row and the history entry — inside the single `INSERT` statement that creates the
client. No caller copies anything. Every permitted path therefore produces the same result, atomically.

**Permitted paths** (both are the same `INSERT` on `clients`, so both run the same triggers):

| Path | Who | What the caller sends |
|---|---|---|
| `convert_lead_to_client(lead)` RPC — used by the UI | delivery manager | only `source_lead_id` |
| Direct API insert, **linked** | delivery manager (the RLS insert policy admits no one else) | only `source_lead_id`; public fields omitted or exactly equal to the lead's |
| Direct API insert, **standalone** | delivery manager | `name` (required), `city`, `country_code`, `website`; `source_lead_id` null |

Contact data for a standalone client is entered afterwards on the client page (UPDATE of `client_private`).

**Triggers on `clients`, in one statement:**

1. `private.guard_client_insert` — BEFORE INSERT, SECURITY INVOKER:
   * stamps `created_by`, `created_at`; refuses a caller who is not an active delivery manager (trusted local sessions
     excepted, as in existing guards);
   * if `source_lead_id` is not null:
     * reads the lead through `private.lead_conversion_source(lead)` — SECURITY DEFINER, executable only by
       `authenticated`, returns nothing unless the caller is an active delivery manager; returns the lead's
       eligibility and public fields;
     * refuses with "Only a won lead with a confirmed contract can become a client" (`23514`) unless the lead exists,
       `stage = 'won'` and `contract_confirmed_at is not null`;
     * refuses with "A client created from a lead takes its details from the lead" (`23514`) if the caller supplied a
       `name`, `city`, `country_code` or `website` that differs from the lead's value (`is distinct from`, after the
       same trimming as the lead guard). Omitted (null) values are allowed. **Conflicting data is never silently
       overwritten and never stored;**
     * sets `name`, `city`, `country_code`, `website` to the lead's values.
2. The row is inserted. The unique index on `source_lead_id` rejects a duplicate here (or, in the RPC, makes
   `on conflict do nothing` skip the row).
3. `private.record_client_created` — AFTER INSERT, SECURITY DEFINER; fires **only if a row was actually inserted**:
   * inserts the one `client_private` row: for a linked client with the lead's `contact_name`, `email`, `phone`
     (read directly from `leads`), for a standalone client empty;
   * for a linked client, inserts **one** `lead_activities` row `kind = 'converted_to_client'`,
     `details = {client_id}`, actor = `auth.uid()`.

**Atomicity:** all three steps belong to one statement. If any step fails — ineligible lead, conflicting data,
duplicate, constraint violation in `client_private`, failure writing the activity — PostgreSQL rolls back the whole
statement: no client, no private row, no activity. There is no intermediate state in which a client exists without
its private row or its history entry. Because the copied columns share the lead's constraints (§3.1, §3.2), copying
itself cannot fail on valid lead data.

**Immutability:** `private.guard_client_update` (BEFORE UPDATE) keeps `source_lead_id`, `created_by` and `created_at`
unchanged for every caller, and column grants exclude `source_lead_id` from UPDATE, so a client can never be linked,
re-linked or unlinked after creation. After creation, the client's fields belong to the client: a manager may edit
them deliberately (for example a new brand name); the lead stays unchanged as sales history. The copy is a snapshot
at conversion time.

**Eligibility after conversion** cannot change, because a confirmed contract locks the lead's stage at `won`
(existing guard).

**Conversion contract** (RPC, direct API, UI and tests agree):

* `convert_lead_to_client(lead uuid) returns table (client_id uuid, created boolean)`, SECURITY INVOKER:
  1. `insert into clients (source_lead_id) values (lead) on conflict (source_lead_id) do nothing returning id` —
     the triggers above do all checking and copying;
  2. a row was returned → `(id, true)`;
  3. nothing returned (already converted, possibly by a concurrent request that committed first) → in a new
     statement, so that row is visible, `select` the existing client → `(id, false)`.
* A **direct API** linked insert has no `on conflict` clause: a duplicate gets `23505`, and the whole statement is
  rolled back.
* The **UI** only uses the RPC. It redirects to the client in both cases and shows "Client created" (`created =
  true`) or "This lead already has a client" (`created = false`); `23505` and both `23514` messages are mapped to
  clear errors in `src/lib/db-errors.ts`.

**Alternative considered:** restricting direct inserts to standalone clients (refusing any direct insert with
`source_lead_id`, e.g. by checking a transaction-local marker set only by the RPC). It is **not needed**, because the
triggers make the direct path produce exactly the RPC's result. It remains a one-rule fallback if review prefers a
single conversion path.

---

## 4. Workflow and status rules

### 4.1 States

| Status | Meaning |
|---|---|
| `todo` | Assigned, not started |
| `in_progress` | The owner is working on it |
| `internal_review` | Submitted; waiting for the manager |
| `changes_requested` | Feedback given; `changes_source` = `internal` or `client` |
| `client_review` | Approved internally; sent to the client; the manager will record the answer |
| `approved` | **The final version is accepted** — by the client (recorded by the manager), or by the manager when no client approval is required (Q3). No further content changes expected. **Not yet complete.** |
| `delivered` | **Complete:** the approved final version was handed over (sent or published) and its final link is recorded in `delivery_url`. Terminal unless reopened (Q4). |
| `cancelled` | Stopped, not completed. Terminal. |

### 4.2 Allowed transitions (the complete list)

| # | From → To | Who | Required input | Event |
|---|---|---|---|---|
| 1 | `todo` → `in_progress` | owner, manager | — | `status_changed` |
| 2 | `in_progress` → `internal_review` | owner, manager | — | `status_changed` |
| 3 | `internal_review` → `changes_requested` (internal) | manager | feedback note | `changes_requested` |
| 4 | `internal_review` → `client_review` | manager | — | `internal_approved` (`client_review_skipped: false`) |
| 5 | `internal_review` → `approved` (no client approval needed, Q3) | manager | — | `internal_approved` (`client_review_skipped: true`) |
| 6 | `client_review` → `approved` | manager | who/how the client approved | `client_approved` |
| 7 | `client_review` → `changes_requested` (client) | manager | client's feedback | `changes_requested` |
| 8 | `changes_requested` → `in_progress` | owner, manager | — | `status_changed` |
| 9 | `approved` → `delivered` | manager, or the owner of this task | valid final URL | `delivered` |
| 10 | `approved` / `delivered` → `changes_requested` (reopen, Q4; source internal or client) | manager | reason | `reopened` |
| 11 | `todo` / `in_progress` / `internal_review` / `changes_requested` / `client_review` / `approved` → `cancelled` | manager | reason | `status_changed` |

Everything else is refused, including any change out of `cancelled`, and owners acting on another member's task.
On reopen (10): `approved_at` and `delivered_at` are cleared, `delivery_url` keeps the previous link (shown as
"Previous delivery"), and the earlier `internal_approved`, `client_approved` and `delivered` events stay untouched.

### 4.3 Enforcement: every status, link and blocker change goes through an action

* `tasks.status`, `tasks.delivery_url` and `tasks.blocked_reason` change **only** through the task RPCs (SECURITY
  INVOKER, so RLS applies): `start_task`, `submit_task`, `review_task(task, decision, note)`,
  `record_client_decision(task, decision, note)`, `deliver_task(task, url, note)`,
  `set_delivery_link(task, url, reason)`, `reopen_task(task, source, reason)`, `cancel_task(task, reason)`,
  `set_task_blocked(task, reason)`.
* Each RPC sets a transaction-local action marker (`housemedia.task_action`, plus the note / source) and then
  updates the row. The BEFORE UPDATE guard `private.guard_task_update`:
  * refuses any change to `status`, `delivery_url` or `blocked_reason` unless the marker names an action that allows
    exactly that change (so a direct API `PATCH` of these columns is always refused — the Data API exposes only the
    `public` and `graphql_public` schemas, so a client cannot set the marker itself; this is asserted by tests §9.4,
    §9.6);
  * checks the transition table, the actor (`is_delivery_manager()` or `assigned_to = auth.uid()` where allowed),
    required inputs, URL validity, and sets `changes_source`, `approved_at`, `delivered_at`.
* The AFTER UPDATE trigger `private.record_task_changes` (SECURITY DEFINER) writes exactly one event with actor,
  timestamp, old and new values and the note.
* Atomicity: guard, row update and event insert run in one statement inside one transaction. If any check fails, or
  the event cannot be written, the whole statement is rolled back: there is never a changed task without its event,
  or an event without its change.
* Direct API updates remain allowed only for managers and only for `title`, `kind`, `assigned_to`, `due_date`,
  `brief` (column grants + guard; reassignment writes `reassigned`). Owners cannot update any column directly.
  `created_by`, `approved_at`, `delivered_at`, `changes_source` are never client-writable.

### 4.4 Final delivery link

* `tasks.delivery_url` is the only final link. It is set by `deliver_task` (transition 9) and corrected only by
  `set_delivery_link`.
* `set_delivery_link`: allowed only while `status = 'delivered'`; caller = manager, or the owner of this task;
  reason required; URL must be valid http(s) and different from the current one. Writes `delivery_link_changed`
  `{from_url, to_url}` with actor, timestamp and reason.
* Re-delivery after a reopen writes `delivered` with `previous_url`, so every final link ever recorded is in the
  history with who, when and why.
* Validation is done by the server action (field error) and by the database (check constraint + guard), regardless
  of the caller. `task_links` can never satisfy "final link required".

### 4.5 Blocker flag (Q1)

`set_task_blocked(task, reason)` sets a reason; `set_task_blocked(task, null)` clears it. Owner or manager, any
non-terminal status, status unchanged. Events `blocked` / `unblocked`. Shown as a badge and a *Blocked* group in My
Work. No dependencies between tasks.

### 4.6 Internal vs client feedback in the UI

Badge **"Changes requested · Internal"** or **"Changes requested · Client"** (from `changes_source`); the latest
feedback note at the top of the task page; the history labels each feedback and reopen event with its source, who
recorded it, when, and the note ("Client feedback, recorded by <manager>").

### 4.7 Reopening (Q4)

Only managers; only from `approved` or `delivered`; reason and source required; one `reopened` event. Nothing in the
history is edited or removed. A reopened task follows the normal flow again (8 → 2 → …).

---

## 5. Permissions

### 5.1 Access matrix

| Data | Delivery manager (active admin) | Task owner (member) | Other members, strategists, project managers |
|---|---|---|---|
| `clients` | read, create (§3.7), update (not `source_lead_id`), archive | read clients where they have a task (public columns only exist here) | none |
| `client_private` | read, update | none | none |
| `projects` | read, create, update, complete / cancel (§6) | read projects where they have a task (incl. brief) | none |
| `tasks` | read; direct update of title, kind, assignee, due date, brief; all actions of §4.2 via RPC | read own; owner actions of §4.2 via RPC; blocker; deliver / correct link on own task (D3) | none |
| `task_links` | read, add, soft-remove | read on own tasks; add / soft-remove on own tasks | none |
| `task_events` | read; insert `comment` | read on own tasks; insert `comment` on own tasks | none |
| Delete anything | no | no | no |

* All existing sales permissions are unchanged (strategists keep lead management; admins keep everything they have).
* "Has a task" = any task, any status, assigned to the member. Reassignment away removes access accordingly.
* `anon`: no privileges. `service_role`: `select` only, as for the existing CRM tables; it is used server-side only and
  is never exposed to the browser.
* RLS enabled on every new table; explicit grants; TRUNCATE refused by trigger; identity and derived columns
  stamped by triggers.
* Pending or deactivated accounts lose all access immediately (every helper requires an active account).

### 5.2 `client_private` policies (per command)

| Command | Privilege for `authenticated` | Policy |
|---|---|---|
| SELECT | `select` | `client_private_select_manager`: **USING** `(select private.is_delivery_manager())` |
| INSERT | **none** | no policy. Rows are created only by `private.record_client_created` (AFTER INSERT on `clients`, SECURITY DEFINER, runs as the table owner) — filled from the lead for linked clients, empty for standalone ones (§3.7) |
| UPDATE | `update (contact_name, email, phone, notes)` | `client_private_update_manager`: **USING** `(select private.is_delivery_manager())` **WITH CHECK** `(select private.is_delivery_manager())`; a BEFORE UPDATE trigger stamps `updated_by` / `updated_at` and refuses changes to `client_id` |
| DELETE | **none** | no policy; TRUNCATE refused by trigger |

Consequences, each covered by a test in §9.2:
* A member's `select` on `client_private` returns no rows; embedding it from `clients`
  (`clients?select=*,client_private(*)`) returns no private data (expected because RLS applies to the embedded table
  too — to be confirmed by the test, not assumed).
* No planned RPC returns private columns: `convert_lead_to_client` returns only `(client_id, created)`; the task and
  project RPCs never read `client_private`.
* The member-facing UI never queries `client_private`; only manager screens do.

---

## 6. Archiving, completion and history

* **Nothing is deleted** through the API: no DELETE privilege on any new table; foreign keys `on delete restrict`.
* **Archive a client** (manager): refused while any of its projects is `active` / `on_hold` or any of its tasks is
  open (not `delivered` / `cancelled`); the error states the counts. An archived client is read-only (no new
  projects or tasks, no edits except un-archive) and stays readable: managers see everything; members keep read
  access to their own past tasks and the client's public columns.
* **Complete or cancel a project** (manager): refused while it has open tasks. The manager delivers or cancels each
  task first (each cancellation requires a reason and writes an event). Nothing is closed implicitly.
* **Lead history:** conversion never modifies the lead; it adds one `converted_to_client` activity.

---

## 7. Dates and time zone

* Task and project deadlines are **dates** (no time).
* "Today" = the calendar date in `APP_TIME_ZONE = "Asia/Riyadh"` (`src/lib/time.ts`), computed on the server and
  passed to queries. *Overdue* = `due_date < today`; *Due today* = `due_date = today`; *Due this week* = within the
  next 7 days; delivered and cancelled tasks are never overdue.
* Database code never uses `current_date` (UTC); dates are parameters.
* Sales follow-ups keep `timestamptz` with times and their current logic.
* Event timestamps are `timestamptz`, displayed in `APP_TIME_ZONE`.

---

## 8. Screens

| Screen | Primary user | Content | Main action |
|---|---|---|---|
| **My Work** (home) | everyone | My tasks: Overdue · Blocked · Changes requested · Due this week · Later; my open sales follow-ups. Managers also: *Waiting for me* (internal review, client review) and *Approved — ready to deliver*. | Next action on a task |
| **Clients** | manager; members see their clients' public data | List (search, status, show archived) → client page: details, private block (manager only), source lead, projects | New project / convert from Sales |
| **Project** | manager; owners of its tasks | Brief, dates, tasks by status | Add task |
| **Task** | owner, manager | Brief, due date, status with only the allowed next actions, blocker, links, final link and previous deliveries, history with feedback sources | Next action |
| **Sales** | existing sales users | Former dashboard metrics + Leads + Pipeline + Follow-ups; "Create client" on a won lead with confirmed contract (manager) | Existing actions |
| **Settings** | everyone | Unchanged | — |

Navigation: **My Work · Clients · Sales · Settings**. Mobile: single-column cards; task actions in a sticky bar.

---

## 9. Test requirements

Layers: pgTAP on a throwaway container (`npm run test:db`), the multi-session harness for concurrency, real-session
API tests against Supabase Local (like `trust-and-auth.e2e.mjs`), and the browser e2e. Every rule has at least one
**allowed** and one **refused** case.

### 9.1 Client creation and conversion

Fixture: a won lead with a confirmed contract and every copied field set (company name with surrounding spaces,
city, country, website without protocol, contact name, email, phone, and sales notes).

**T1 — RPC copies every field.** Manager calls `convert_lead_to_client` → `created = true`; `clients` has
`name` (trimmed), `city`, `country_code`, `website` equal to the lead's; `client_private` has `contact_name`,
`email`, `phone` equal to the lead's and `notes` null (sales notes not copied); exactly one `converted_to_client`
activity on the lead with `details.client_id` = the new id and the manager as actor; the lead row is unchanged.

**T2 — direct API conversion is identical.** On a second, identical fixture lead, the manager inserts
`{source_lead_id}` directly through PostgREST → the resulting `clients` row, `client_private` row and activity are
column-for-column identical to T1's (apart from ids and timestamps). Also allowed: a direct insert that repeats the
lead's exact public values.

**T3 — ineligible or nonexistent lead refused**, through the RPC **and** the direct API: lead not won; won without a
confirmed contract; nonexistent id. Each returns `23514` (or a foreign-key error for the nonexistent id) and leaves
zero new rows in `clients`, `client_private` and `lead_activities`.

**T4 — duplicates and concurrency.**
* Second RPC call → `(same id, false)`; still one client, one private row, one activity.
* Direct API insert for an already converted lead → `23505`; counts unchanged.
* Multi-session: two sessions call the RPC for the same lead at the same moment → both return the same id, exactly
  one `created = true`, one client, one private row, one activity.
* Multi-session: an RPC call and a direct insert race → one client; the RPC loser gets `(id, false)`, the direct
  loser `23505`; one private row, one activity.

**T5 — failed conversion leaves nothing behind.** Inside the rolled-back pgTAP transaction, a temporary test-only
trigger on `lead_activities` raises an error for `converted_to_client`; the conversion (RPC and direct) fails, and
`clients`, `client_private` and `lead_activities` contain no new row. Same assertion after each refusal in T3 and
T6.

**T6 — no conflicting copied data.** A direct insert with `source_lead_id` and a `name`, `city`, `country_code` or
`website` that differs from the lead's → refused (`23514`, "takes its details from the lead"), nothing created; a
direct insert with those fields omitted → the lead's values are stored. A later `update` of `source_lead_id` (set,
change or clear) by anyone → refused.

**T7 — who may create.** Standalone direct insert by a manager → allowed, empty private row, **no** lead activity;
standalone insert without `name` → refused. Any creation (RPC, linked or standalone) by a strategist, project
manager, member, pending or deactivated admin, `anon` or `service_role` → refused, nothing created.

### 9.2 `client_private`
* Manager: select returns the row; update of each column succeeds and stamps `updated_by`.
* Member owning a task under the client: select → 0 rows; `clients?select=*,client_private(*)` → no private values;
  insert, update, delete → refused; the client's public columns readable.
* Member without a task under the client: client, projects, tasks and private row all invisible.
* Manager: insert and delete on `client_private` → refused (no privilege); update of `client_id` → refused.
* `anon` → refused; `service_role` → read-only.

### 9.3 Roles
* Strategist and project manager get no delivery access beyond tasks assigned to them.
* Member cannot create clients, projects or tasks; cannot update any task column directly; cannot act on another
  member's task. Pending / deactivated accounts see nothing.

### 9.4 Status transitions
* Each of transitions 1–11 succeeds via its RPC for each permitted actor.
* Refused examples: `todo → delivered`, `in_progress → approved`, `client_review → delivered`, any change from
  `cancelled`, owner recording a client decision, owner approving, owner reopening, owner cancelling, reopen of a
  task that is not approved/delivered, required note missing.
* Refused: direct API `PATCH tasks set status = …` for every target status, by owner and by manager (no action
  marker) — the row and the event count stay unchanged.

### 9.5 History
* Full cycle (submit → internal changes → resubmit → to client → client changes → resubmit → client approval →
  delivered → reopen (client) → resubmit → approved without client → delivered) produces one event per action, in
  order, with correct kind, source, actor, note and URLs; earlier approval and delivery events remain unchanged.
* `changes_source` follows the latest feedback; UI badges read "Internal" / "Client".
* `task_events`: update and delete refused for everyone; users can insert only `comment` on tasks they can access.

### 9.6 Final link
* Refused: `deliver_task` with no URL, a non-http(s) URL, or on a task that is not `approved`; by another member.
* Allowed: owner delivers their own approved task; manager delivers any approved task.
* Allowed: `set_delivery_link` by manager or owner on a delivered task with a reason → event with `from_url`,
  `to_url`, actor, timestamp and reason.
* Refused: correction without a reason, to an invalid URL, to the same URL, on a non-delivered task, by another
  member — and after each refusal `delivery_url` and the event count are unchanged.
* Refused: direct API `PATCH tasks set delivery_url = …` (owner and manager), and direct `PATCH` setting `status =
  'delivered'` together with a URL — no change, no event.
* A `task_links` draft or reference cannot satisfy delivery.

### 9.7 Archiving and dates
* Archive client with active projects or open tasks → refused with counts; without → allowed; archived client
  read-only; history still readable as in §6.
* Complete / cancel project with open tasks → refused.
* Overdue / due-today grouping uses Asia/Riyadh dates (fixed dates around midnight UTC / Riyadh).

### 9.8 Regression
* All existing suites stay green (pgTAP 00 / 10 / 20, multi-session, trust-and-auth, browser e2e). E2E checks that
  refer to the dashboard are updated to the Sales area; none is removed.

---

## 10. Preserving sales

* Routes `/leads`, `/leads/new`, `/leads/[id]`, `/pipeline`, `/follow-ups` keep working unchanged.
* The dashboard content moves to the Sales overview with every figure kept: active leads, new leads (7 days), my
  follow-ups due today, my overdue follow-ups, active leads by stage, upcoming meetings (7 days), recent activity.
* My Work reads the user's open follow-ups from the existing table (no copy).
* No sales table, policy or function changes; the only sales-side addition is the enum value `converted_to_client`
  and activities written by the new client trigger.

---

## 11. Implementation plan

Each step: one new migration (never editing an applied one), validated first on a throwaway container, then applied
to **Supabase Local only**, plus its tests and UI. A step is complete only when its acceptance criteria pass together
with all existing suites, lint, type check and build.

| Step | Migration | Contents | Acceptance criteria | Tests |
|---|---|---|---|---|
| **D-1 Clients** | `…_delivery_clients.sql` | enum value `converted_to_client`; `client_status`; `clients`, `client_private` (copied columns with the lead's constraints); triggers `guard_client_insert`, `record_client_created`, `guard_client_update`; helpers `is_delivery_manager`, `lead_conversion_source`; RPC `convert_lead_to_client`; Clients list and page; "Create client" (RPC) on eligible leads | Every linked creation path yields the same client, private row and single activity, copied by the database; repeated and concurrent requests create one client; ineligible leads and conflicting data refused with nothing left behind; members cannot read private fields | §9.1 T1–T7, §9.2, §9.3 (clients), §9.8 |
| **D-2 Projects and tasks** | `…_delivery_projects_tasks.sql` | `projects`, `tasks`, `task_links`, `task_events`, access helpers, `start_task` / `submit_task` (transitions 1–2), reassignment and link events; project and task pages | Manager creates a project and assigns a task; the owner sees and starts it; other members see nothing; direct status updates refused | §9.2 (members), §9.3, §9.4 (1–2 + direct refusal), §9.8 |
| **D-3 Review, approval, delivery** | `…_delivery_review_flow.sql` | Transitions 3–11, feedback sources, blocker, final link and correction, reopen, archiving and completion rules | Full cycle with correct history; internal and client changes distinguishable; final link rules hold | §9.4, §9.5, §9.6, §9.7, §9.8 |
| **D-4 My Work and navigation** | none (UI only) | My Work home; Sales area with the moved dashboard; navigation My Work · Clients · Sales · Settings | Each role lands on relevant work; all sales functions and metrics reachable; usable at 390 px | §9.8, browser e2e per role, mobile check |

Note for D-1: PostgreSQL does not allow a newly added enum value to be used in the same transaction that adds it.
The migration only references `converted_to_client` inside a trigger function body (evaluated later, at run time);
this is confirmed on the throwaway container before applying.

---

## 12. Migration safety and rollback

* **A rollback that drops new tables deletes their data permanently** — clients, private contact data, projects,
  tasks, links and their entire history. Being "additive" makes a migration safe to *apply*, not safe to *undo*.
* **Enum values cannot be removed** in PostgreSQL without recreating the type; `converted_to_client` stays even if D-1
  is rolled back (it is harmless when unused).
* **Reverting application code does not undo a migration.** The schema, triggers and data remain; old code simply
  stops using them. Conversely, dropping the schema while new code is deployed breaks the app.
* **Destructive rollback is allowed only** on Supabase Local or a throwaway container, when the data in the new tables
  is test data, and only after you confirm it. Preferred even locally: a forward-fix migration.
* **Before any migration touches an environment with real business data** (the remote project): a verified backup and
  a tested restore, the migration reviewed and run first against a copy, a written rollback plan (forward-fix, or
  restore from backup), and **separate explicit authorization**. Production deployment and remote migrations are
  never part of D-1 … D-4.

---

## 13. Remaining uncertainty

* PostgREST embedding of an RLS-protected table (`clients?select=*,client_private(*)`) is expected to return no
  private data; this is asserted by test §9.2 rather than assumed.
* The conversion relies on documented PostgreSQL behaviour: with `insert … on conflict do nothing`, BEFORE INSERT
  triggers run, but a row skipped because of the conflict fires no AFTER INSERT trigger, so no second private row or
  activity is written. T4 asserts this rather than assuming it.
* The exact error codes surfaced by PostgREST for refused direct updates are confirmed when the tests are written;
  the UI maps them to messages as in the existing `src/lib/db-errors.ts`.
* The remote project's schema and data are unknown (F5); nothing in this plan touches it.

## 14. Risks

* **Scope creep:** v1 limited to §1.
* **Permission mistakes:** allowed and refused tests for every rule, at database and real-API level.
* **Two kinds of to-do (follow-ups and tasks):** separate data, shown together in My Work.
* **Data loss on rollback:** governed by §12.
