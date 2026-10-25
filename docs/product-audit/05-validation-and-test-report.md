# 05 — Validation and test report

**Audit date:** 2026-10-24 · **State:** commit `3fee570`

Labels: **PASS** (ran and passed) · **FAIL** (ran and failed) · **BLOCKED** (could not run) · **NOT RUN** (not
attempted).

## 1. Checks executed on 2026-10-24

| Check | Command | Result | What it proves |
|---|---|---|---|
| Lint | `npx eslint` | **PASS** (exit 0) | No lint errors in the repository |
| Type check | `npx tsc --noEmit` (existing generated route types, no regeneration) | **PASS** (exit 0) | The TypeScript code type-checks, including translation keys |
| Dependency audit | `npm audit --json` | **PASS**: 0 vulnerabilities | No known advisories in installed dependencies |
| Secret scan of committed files | custom read-only scan (key patterns, JWTs, private keys, DB URLs, remote host, personal emails, password literals) | **PASS**: 2 false positives (a prompt label and a validation key) | No secrets or personal data in commit `3fee570` |

## 2. Checks not possible on 2026-10-24

| Check | Command | Result | Reason |
|---|---|---|---|
| pgTAP database suites | `npm run test:db` | **BLOCKED** | Docker daemon not running (no Supabase Local, no throwaway containers) |
| Concurrency / isolation / expiry | `npm run test:db:concurrency` | **BLOCKED** | Docker not running |
| PostgREST / GoTrue trust checks | `npm run test:e2e:auth` | **BLOCKED** | Docker not running |
| Browser end-to-end | `npm run test:e2e:app` | **BLOCKED** | No database, no app server, and it requires the owner password (only the user knows it) |
| Mobile / desktop visual inspection | — | **BLOCKED** | Same reasons |
| Production build | `npm run build:local` | **NOT RUN** | It regenerates `.next` (generated files); excluded from the read-only phase |
| Accessibility tooling (automated) | — | **NOT RUN** | No accessibility tool is installed; not added during the audit |

## 3. Historical results (not re-run against commit `3fee570`)

Run against Supabase Local / throwaway containers during development, 2026-10-19 and 2026-10-20:

| Suite | Result | Last run relative to the final code changes |
|---|---|---|
| pgTAP `00_privileges` / `10_account_security` / `20_crm` | 20 / 102 / 97 PASS, 0 FAIL | After the last application change (`src/lib/auth.ts`) |
| PostgREST / GoTrue / pg-meta trust checks | 28/28 PASS | After the last application change |
| Production build, lint, type check | PASS (build 48/48 pages) | After the last application change |
| Multi-session (races, isolation levels, invitation expiry) | 27/27 PASS | Before the `src/lib/auth.ts` change (which does not touch the database) |
| Browser end-to-end (`e2e/crm.e2e.mjs`) | 49/49 PASS | **Before** the `src/lib/auth.ts` change and before the test's own owner-password handling was rewritten; not run since |

The last changes to application code were `src/lib/auth.ts` (`await connection()` before reading the session) and
`src/proxy.ts` (account-status redirects, verified by the 49/49 run). The browser test therefore has not been run
against the final code.

## 4. What remains untested

* Everything in section 2 for this exact commit.
* Real-device mobile behaviour, colour contrast, screen-reader use.
* Behaviour against the remote Supabase project (never touched).
* Dashboard figures have no dedicated test (queries reviewed in code only).
* Double-submit behaviour beyond button disabling.

## 5. To re-establish a green baseline

1. Start Docker Desktop, then `npx supabase start`.
2. `npm run test:db`, `npm run test:db:concurrency`, `npm run test:e2e:auth`.
3. `npm run build:local && npm run start:local`, then in another terminal `npm run test:e2e:app` (asks for the owner
   password at a hidden prompt).
