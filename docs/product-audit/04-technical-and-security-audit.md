# 04 — Technical and security audit

**Audit date:** 2026-10-24 · **State:** commit `3fee570`
**Limitation:** database and runtime checks were not executable on 2026-10-24 (Docker not running). Security results
marked "historical" come from test runs on 2026-10-19/20 against Supabase Local and throwaway containers; they have
not been re-run against this exact commit. No production / remote system was inspected or modified.

## 1. Authentication and sessions — VERIFIED (code) / historical tests

* Email + password via Supabase Auth; public sign-up disabled (`[auth].enable_signup = false`); the email provider is
  enabled so invited users can sign in (`supabase/config.toml`). Historical: public sign-up returned
  `422 signup_disabled`.
* `src/proxy.ts`: refreshes the session, redirects anonymous requests to `/login`, and redirects signed-in accounts
  that are not active to `/account` before rendering. Server Action requests are passed through and authorize
  themselves (`requireActiveUser()` in all 16 CRM actions).
* `src/lib/auth.ts`: `getCurrentUser()` validates the JWT (`getClaims`) and reads status and roles from the database,
  never from token metadata.
* Historical: e2e A2–A11 (deactivated user with an existing session blocked on pages, stale forms and direct API).

## 2. Authorization and data isolation — VERIFIED (code) / historical tests

* RLS enabled on every table; explicit column-level grants; `anon` has no access; `service_role` is read-only on CRM
  tables.
* Leads: admins/strategists see all; others only as owner or collaborator; sourcing grants nothing; `created_by`
  stamped by trigger; `sourced_by` immutable; owner changes manager-only; contract confirmation admin-only.
* Follow-ups: assignee must have access to the lead; assignee may change status only.
* Accounts: admin-only invitations and role changes; last-admin protection (incl. concurrent changes); trust model
  based on `session_user` allow-list (migration `20261019120200`).
* Historical: pgTAP 20 + 102 + 97 = 219 assertions PASS; multi-session 27/27 PASS; PostgREST/GoTrue trust checks
  28/28 PASS; browser R1–R7 PASS.

## 3. Findings

| ID | Finding | Severity | Evidence | Label |
|---|---|---|---|---|
| F3 | No version history before 2026-10-24: all work was untracked. **Resolved** by commit `3fee570`; still no remote backup (no remote configured). | P1 → mitigated | `git log` | VERIFIED |
| F5 | Not ready for real use on the remote project: migrations were only applied to Supabase Local; remote schema UNKNOWN; `.env.local` has no `SUPABASE_SECRET_KEY`, so invitation emails cannot be sent by an app configured from it; SMTP for the remote project not configured by this work | P1 (go-live blocker) | `.env.local` variable names, `src/lib/supabase/admin.ts` | VERIFIED / remote UNKNOWN |
| F4 | No self-service password recovery | P2 | no `resetPasswordForEmail` in `src/` | VERIFIED |
| F8 | Admin role grant is one click without confirmation (authorization itself is correct: only admins can do it) | P2 | `settings/team/page.tsx` | VERIFIED |
| F15 | The proxy reads the caller's profile on every signed-in request (one indexed primary-key query) | P3 | `src/proxy.ts` | VERIFIED; performance impact INFERRED negligible for a small team |
| F14 | Local test residue: deactivated `e2e-member-…` accounts and accepted invitations accumulate in Supabase Local (deletion is forbidden by design) | P3 (local only) | e2e design | VERIFIED |
| — | Single time zone (Asia/Riyadh) for due/overdue logic | P3 | `src/lib/time.ts` | VERIFIED |

No P0 finding. No secret, token or personal data was found in the committed files (secret scan, 2026-10-24).

## 4. Data integrity

* Leads, follow-ups and account history are never deleted through the API (archive / cancel / deactivate). TRUNCATE
  is refused by trigger on all CRM tables. VERIFIED.
* Duplicate prevention: one open invitation per email (unique index); case-insensitive unique profile email;
  collaborator primary key; follow-up completion logged once (partial unique index). VERIFIED.
* Duplicate submissions: submit buttons disable while pending; database constraints catch true duplicates. VERIFIED
  in code; no specific double-submit test.
* Search input is passed as a parameter (`ilike` with escaped `%`, `_`, `\`); no raw SQL from user input. VERIFIED.

## 5. Sensitive data exposure

* Historical (2026-10-19): client bundles contained none of the secret key, service-role key or JWT secret.
* Raw database errors are mapped to message keys and not shown to users (`src/lib/db-errors.ts`). VERIFIED.
* Scripts never print keys or passwords (`scripts/*`, tests redact tokens). VERIFIED in code.

## 6. Dependencies

`npm audit` on 2026-10-24: 0 vulnerabilities (info/low/moderate/high/critical all 0). PASS.

## 7. Backup and recovery

No documented backup or restore procedure for the remote database (UNKNOWN whether the Supabase plan includes
point-in-time recovery). Code backup: local Git only (no remote).
