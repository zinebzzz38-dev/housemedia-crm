# 02 — UX and simplicity audit

**Audit date:** 2026-10-24 · **State:** commit `3fee570`
**Limitation:** the application could not be run during this audit (Docker / Supabase Local not running). Findings
below come from the code (VERIFIED) and from behaviour observed while writing and running the browser test on
2026-10-20 (OBSERVED). **No mobile or desktop screen was inspected visually on 2026-10-24**; responsive findings are
derived from layout code and must be confirmed in a browser.

## 1. Who uses the app today

| Person | What the app offers them today | Label |
|---|---|---|
| Agency manager | Prospecting (leads, pipeline, follow-ups), team administration, dashboard | VERIFIED |
| Graphic designer | Nothing specific: no tasks, briefs, files or reviews exist for design work | VERIFIED (schema) |
| Video editor | Nothing specific (same reason) | VERIFIED (schema) |
| External clients | No access (by design: invitation-only team accounts) | VERIFIED |

The biggest usability issue is therefore not a screen detail: two of the three team roles have no reason to open the
application (see [03](03-workflow-audit.md), finding F1).

## 2. Navigation

Main navigation (`src/components/nav-items.ts`): Dashboard, Leads, Pipeline, Follow-ups, Audits, Reports, Settings.

| ID | Problem | Evidence | Affected | Consequence | Smallest improvement | Verification |
|---|---|---|---|---|---|---|
| F6 | 2 of 7 menu items are placeholders (Audits, Reports); Settings also shows a "Message templates — coming in a later phase" card. Audits shows a disabled "New audit" button. | `audits/page.tsx`, `reports/page.tsx`, `settings/page.tsx` (VERIFIED) | Everyone | Menu promises features that do not exist; extra clicks to dead ends | Hide the items until they exist | Menu shows only working sections; no route links to a placeholder |
| F7 | Leads and Pipeline are two menu items showing the same records (list vs. board); the dashboard repeats the stage counts | `leads/page.tsx`, `pipeline/page.tsx`, dashboard "byStage" (VERIFIED); impact INFERRED, not user-tested | Manager | Two places to look for the same thing | One "Sales" section with a List / Board switch | One menu item; both views reachable in one click; filters preserved |

The active menu item is highlighted (`sidebar-nav.tsx`, `aria-current="page"`) — VERIFIED.

## 3. Screens and forms

| ID | Problem | Evidence | Affected | Consequence | Smallest improvement | Verification |
|---|---|---|---|---|---|---|
| F13 | The lead form shows 19 inputs at once (including 6 social/website links); only the company name is required | `leads/lead-form.tsx` (VERIFIED) | Manager | Slower entry; important fields lost among optional ones | Collapse "Website and social media" by default; keep required/important fields first | Creating a lead with only a name and city needs no scrolling on desktop |
| F8 | Granting or removing a role (including **Admin**) is a single click with no confirmation, while activate/deactivate ask for confirmation | `settings/team/page.tsx` lines ~154–160 (role buttons are `SubmitButton`), deactivate uses `ConfirmSubmit` (VERIFIED) | Manager | Full admin rights can be granted by a mis-click | Confirmation dialog for Admin grant/removal | Clicking "+ Admin" opens a dialog; cancelling changes nothing |
| F10 | Updating a follow-up takes two steps (choose status, press "Update"); a completed item disappears from the current view and its success message disappears with it | `components/follow-up-item.tsx` lines 81–84 (VERIFIED); disappearing item OBSERVED while writing e2e F4 on 2026-10-20 | Whoever is assigned | Uncertainty whether the change saved | One "Mark done" button; feedback that survives the re-render (e.g. a page-level notice) | Completing shows a visible confirmation after the list refreshes |
| F4 | No "Forgot password?" on the sign-in page | `login/page.tsx`, no `resetPasswordForEmail` (VERIFIED) | Every user | A user who forgets their password needs an admin with Supabase dashboard access | Self-service reset by email | Request reset → email (Mailpit locally) → set new password → sign in |

Positive, VERIFIED in code: required fields are marked; validation errors are field-specific and translated
(`messages/*.json` "Errors"); destructive actions (archive, revoke, deactivate) use a confirmation dialog; every
data screen has loading skeletons, empty states and an error message; database refusals are mapped to understandable
messages (`src/lib/db-errors.ts`).

## 4. Feedback and states

VERIFIED in code: server actions return a success or error message shown next to the form (`ActionForm`); pending
state disables submit buttons with a spinner; nothing is updated optimistically, so a database refusal is never
shown as success. Limitation: see F10 (message lost when the item moves out of view).

## 5. Visual consistency and accessibility

VERIFIED in code: shared button / input / badge styles (`src/components/ui.tsx`); labels on all inputs (visible or
`sr-only`); `aria-current`, `aria-pressed`, `aria-busy`, `role="alert"/"status"`; skip-to-content link; dialogs use
native `<dialog>` (focus handling and Escape). Status badges always include text, not colour alone. Overdue dates add
an icon plus screen-reader text.
NOT VERIFIED: colour contrast, focus visibility and keyboard order in a real browser (BLOCKED on 2026-10-24).

## 6. Mobile and responsive behaviour

| ID | Problem | Evidence | Label |
|---|---|---|---|
| F9 | The leads table has `min-w-[56rem]` and the invitations table `min-w-[40rem]`: on a phone both scroll sideways | `leads/page.tsx:86`, `settings/team/page.tsx:94` | VERIFIED in code; visual impact INFERRED (not viewed) |
| — | Pipeline columns are 16rem wide in a horizontal scroller | `pipeline/page.tsx` | VERIFIED in code; acceptable for a board, not viewed |
| — | Mobile navigation drawer exists and mirrors in RTL (`start-0`) | `components/mobile-nav.tsx` | VERIFIED in code |

Smallest improvement for F9: render rows as cards below the `sm` breakpoint. Verification: at 390 px width no
horizontal page scroll; every column's information still visible.

## 7. Language and locale

English and Arabic are complete and key-checked (`npm run typecheck` fails on a missing key). Arabic layout is RTL
(OBSERVED in e2e I1 on 2026-10-20). All dates use one fixed zone, Asia/Riyadh (`src/lib/time.ts`) — F12, matters
only if the team or clients work in other zones (UNKNOWN).
