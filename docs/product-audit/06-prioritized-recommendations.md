# 06 — Prioritized findings and recommendations

**Audit date:** 2026-10-24 · **State:** commit `3fee570`
Priorities: **P0** critical · **P1** high · **P2** medium · **P3** low. Effort: S / M / L / XL (relative, uncertain).
No P0 finding.

| ID | Title | Category | Priority | Confidence | Effort |
|---|---|---|---|---|---|
| F1 | No support for delivery work (clients, projects, tasks, review, approval) | Workflow | P1 | High (VERIFIED schema) | XL (design M) |
| F2 | Roles do not match the team (manager, designer, video editor) | Workflow / permissions | P1 (with F1) | High | S–M |
| F3 | No version history | Operations | P1 → mitigated by commit `3fee570`; remote backup pending | High | S |
| F5 | Not ready for the remote project (migrations, SMTP, server key, real admin) | Operations | P1 (go-live) | High; remote state UNKNOWN | M |
| F4 | No self-service password recovery | UX / auth | P2 | High | M |
| F6 | Placeholder menu items (Audits, Reports, Templates) | UX | P2 | High | S |
| F8 | Admin role granted with one click | UX / safety | P2 | High | S |
| F10 | Follow-up completion: two steps, feedback lost | UX | P2 | High (OBSERVED) | S |
| F9 | Tables overflow on phones | UX / mobile | P2 | Medium (code only) | M |
| F7 | Leads and Pipeline duplicate navigation | UX | P3 | Medium (INFERRED) | M |
| F13 | Long lead form | UX | P3 | High | S |
| F12 | Single fixed time zone | UX | P3 | Low need (UNKNOWN) | S |
| F14 | Local test-account residue | Test hygiene | P3 | High | S |
| F15 | Profile query on every request | Performance | P3 | Medium | — (no action) |

## Details

### F1 — No support for delivery work (P1)
* **Evidence:** only `profiles`, `user_roles`, `account_invitations`, `leads`, `lead_collaborators`, `follow_ups`,
  `lead_stage_history`, `lead_activities` exist (`supabase/migrations/`).
* **Current:** the app ends at "contract confirmed"; production work is tracked elsewhere.
* **Expected:** a won lead becomes a client; projects and tasks with assignee, due date, brief, links, feedback,
  internal review and recorded client approval; a My Work screen.
* **Impact:** designer and video editor have no use for the app; manager has no production visibility.
* **Solution:** [08-delivery-workflow-design.md](08-delivery-workflow-design.md), built in small stages.
* **Risks:** scope creep; permissions complexity. Mitigation: smallest model, reuse existing patterns and tests.
* **Acceptance:** a manager converts a won lead to a client once, creates a project and assigns a design task; the
  designer sees it in My Work, submits for review; the manager requests changes, then records client approval;
  the task is delivered with a link. All enforced by RLS and covered by pgTAP + e2e.

### F2 — Roles do not match the team (P1, part of F1)
* **Evidence:** `app_role` = admin, strategist, project_manager, member.
* **Solution:** keep the enum; treat **admin** (+ optionally project_manager) as "manager" and **member** as designer /
  video editor. Disciplines are expressed by task assignment, not by roles. Decision required (see 08 §9).

### F3 — No version history (P1, mitigated)
* **Done:** initial commit `3fee570` on 2026-10-24.
* **Remaining:** an off-machine backup (private remote repository) — requires your decision; not pushed.

### F5 — Not ready for the remote project (P1, go-live)
* **Solution:** a go-live checklist executed with separate authorization: review remote schema, apply migrations,
  configure SMTP and redirect URLs, set the server-only secret key in the hosting environment, bootstrap the real
  admin, run smoke tests.
* **Acceptance:** a real invitation email is received and accepted on the deployed app.

### F4 — Password recovery (P2)
* **Solution:** "Forgot password?" link → request page (`resetPasswordForEmail`, redirect to `/auth/confirm`
  `type=recovery`) → existing set-password page. Uniform response whether or not the email exists.
* **Acceptance:** locally, the reset email arrives in Mailpit and the new password works; unknown emails get the same
  message.

### F6 — Placeholder menu items (P2)
* **Solution:** remove Audits and Reports from `nav-items.ts` and the Templates card from Settings (pages may stay
  reachable by URL or be removed).
* **Acceptance:** no visible menu item leads to "coming soon".

### F8 — One-click admin grant (P2)
* **Solution:** use the existing `ConfirmSubmit` for granting or removing Admin.
* **Acceptance:** granting Admin requires confirming a dialog; e2e test added.

### F10 — Follow-up completion (P2)
* **Solution:** a "Mark done" button next to the status control; success notice rendered outside the item.
* **Acceptance:** one click completes; a confirmation remains visible after the list refreshes.

### F9 — Mobile tables (P2)
* **Solution:** card rows below `sm` for Leads and Invitations.
* **Acceptance:** at 390 px, no horizontal page scroll; checked in a browser.

### F7, F13, F12, F14, F15 (P3)
* F7: one "Sales" section with List / Board switch. F13: collapse optional fields. F12: decide whether a per-user
  time zone is needed. F14: document or periodically ignore test accounts locally. F15: no action now.
