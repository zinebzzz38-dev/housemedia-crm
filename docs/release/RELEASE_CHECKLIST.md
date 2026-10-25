# Release checklist

**Dev** = responsible developer, **Admin** = agency manager (product owner). Tick in order; stop at the first "no".
Details for each step are in `DEPLOYMENT_RUNBOOK.md` (section numbers in brackets).

## Before release day

- [ ] **Dev** All local checks pass on the release commit, and the readiness report is up to date. [§1]
- [ ] **Admin** Has read the readiness report's limitations and approves going ahead.
- [ ] **Admin** Has chosen the host and the domain; HTTPS works on the domain.
- [ ] **Admin** Has a custom SMTP account for the app's emails (invitations, password resets).
- [ ] **Dev + Admin** Staging passed according to `STAGING_LAUNCH_PLAN.md` §15 (approval A6), or the owner has
      explicitly accepted launching without staging. [§5]

## Release (one sitting, Dev with Admin available)

- [ ] **Dev** `migration list` shows the expected state (none, or 1–12 applied; nothing unexpected). [§3]
- [ ] **Dev** Backup taken **and** `npm run backup:verify` says "readable and complete". Latest automatic backup time noted. [§4]
- [ ] **Admin** Gives the explicit go-ahead to change production.
- [ ] **Dev** `db push --dry-run` lists only the expected migrations; then `db push`; `migration list` shows all 15. [§6]
- [ ] **Dev** Post-migration SQL checks match (user and lead counts unchanged, 0 clients, RLS on everywhere). [§6]
- [ ] **Dev** Auth settings, both email templates, SMTP, redirect URLs, sign-up off. [§7]
- [ ] **Dev** Host variables set (secret key marked secret); app built and deployed from the release commit. [§7]
- [ ] **Dev** First admin bootstrapped (fresh project only). [§8]

## Smoke test (Admin + one team member) [§9]

- [ ] Sign-in, sign-out, wrong password, password reset email (link on our domain), security headers.
- [ ] Won lead → confirm contract → create client; a second click doesn't create a duplicate.
- [ ] Member can't see client contact details.
- [ ] Project → task → start → submit → request changes → blocker → resubmit.
- [ ] Send to client → record client approval → deliver with link → reopen → cancel.
- [ ] Client archive refused while work is open; allowed after; restore works.
- [ ] Sales overview, leads, pipeline, follow-ups load.

## After release

- [ ] **Admin** Invites the designer and video editor (Settings → Team) and shares `TEAM_USER_GUIDE.md`.
- [ ] **Dev** Day 1: server logs checked; no unexpected errors. [§10]
- [ ] **Dev** Week 1: automatic backups visible; one manual backup taken and verified.
- [ ] If a security smoke test failed or data looks wrong: roll back the app at once, then decide on the database. [§11]
