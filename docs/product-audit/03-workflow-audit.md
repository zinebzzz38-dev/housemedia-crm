# 03 — Agency workflow audit

**Audit date:** 2026-10-24 · **State:** commit `3fee570`

Reference workflow (from the brief): client acquisition and onboarding → client workspace → marketing strategy →
content planning → scriptwriting → design and video production → internal review → client approval → delivery and
publishing → performance tracking → reporting and retention.

## 1. Current coverage

| Stage | Supported today? | Evidence | Label |
|---|---|---|---|
| Client acquisition (prospects, outreach, follow-ups, pipeline) | **Yes** | `leads`, `follow_ups`, `lead_stage_history`, `lead_activities`; pages Leads / Pipeline / Follow-ups | VERIFIED |
| Contract signed | Partly: an admin can "confirm contract" on a won lead; it only records who/when | `leads.contract_confirmed_at/by`, guard `guard_lead_update` | VERIFIED |
| Onboarding / client workspace | No | no client entity | VERIFIED |
| Strategy, content planning, scripts | No (only "service interests" on a lead) | `lead_service` enum | VERIFIED |
| Design and video production tasks | No | no task / deliverable entity | VERIFIED |
| Internal review, client approval | No | — | VERIFIED |
| Delivery and publishing | No | — | VERIFIED |
| Performance tracking, reporting | No (Reports page is a placeholder) | `reports/page.tsx` | VERIFIED |

## 2. Area findings

### A. Client management
There is no client record. After a contract is confirmed, the lead stays a lead; contact details, notes and history
remain on it. Any onboarding information has to live outside the app (INFERRED).

### B. Projects and campaigns
Not present. Property listings, campaign goals, deliverables and deadlines cannot be recorded (VERIFIED).

### C. Content production
Not present. Briefs, scripts, design files, video versions and feedback are not tracked (VERIFIED). Designers and
video editors have no assigned work in the app.

### D. Team task management
Only **sales follow-ups** exist. They do answer "who owns it / when is it due / is it overdue" for prospecting
(VERIFIED: assignee, due date, status, overdue indicator, My/Everyone views). There is no equivalent for production
work, no "blocked" or "awaiting review" state, and no single "My Work" screen across task types.

### E. Client communication and approvals
No client accounts (intended). No place to record feedback or approval decisions, and no distinction between
internal approval and client approval (VERIFIED). A reliable decision record exists only for sales stages
(`lead_stage_history`).

### F. Reporting and performance
Dashboard figures are real queries over leads and follow-ups the user can access (VERIFIED in code). No delivery,
content-performance, lead-generation-for-clients or financial metrics exist; none are faked (VERIFIED). Revenue and
profitability: no financial data stored (VERIFIED).

### G. Workload and bottlenecks
INFERRED from the missing entities: hand-offs between manager, designer and editor (brief → draft → review →
changes → client approval → delivery) happen outside the app, so the manager cannot see from the CRM what is
blocked, overdue or awaiting review in production.

## 3. Current workflow (as supported)

```
Prospect found ─► Lead (owner, source) ─► Follow-ups ─► Pipeline stages ─► Won ─► [admin] Contract confirmed
                                                                                        │
                                                                     (everything after this: outside the app)
```

## 4. Proposed simpler future workflow

```
Lead won + contract confirmed ─► Client (created from the lead, once)
Client ─► Project (e.g. a listing launch or a month of content)
Project ─► Tasks / deliverables (script, design, video, …) assigned to one person, with due date, brief, links
Task: To do ─► In progress ─► Internal review ─► (changes requested ↺) ─► Client review ─► Approved ─► Delivered
                                   manager decides            manager records the client's decision
Everyone ─► "My Work": what is assigned to me, what is overdue, what is waiting for my review
```

Detailed design: [08-delivery-workflow-design.md](08-delivery-workflow-design.md). Not recommended for the first
version: client portal, file uploads, publishing integrations, automated notifications, performance analytics.
