# 07 — Proposed product experience

**Status:** proposal for review, based on [03](03-workflow-audit.md) and [06](06-prioritized-recommendations.md).
Nothing here is implemented.

## 1. Proposed navigation (smallest coherent set)

| Today | Proposed | Reason |
|---|---|---|
| Dashboard | **My Work** (home) | A home screen should say what to do next; manager figures move into a compact section on the same page |
| Leads + Pipeline | **Sales** (List / Board switch) | Same records; one place |
| Follow-ups | Inside **My Work** (sales follow-ups) and on each lead | Follow-ups are personal to-dos |
| — | **Clients** (projects and tasks inside each client) | The delivery workflow (F1) |
| Audits, Reports | Hidden until built | No placeholders (F6) |
| Settings | **Settings** | Profile, language, team (admins) |

Result: **My Work · Clients · Sales · Settings** (4 items instead of 7). A separate Calendar or Reports section is
not proposed until there is data and a demonstrated need.

## 2. Screens

### My Work (home)
* **Primary user:** everyone. **Purpose:** decide what to do next.
* **Most important information:** my tasks grouped as *Overdue · Due this week · Changes requested · Later*, then my
  sales follow-ups; for managers, a *Waiting for me* group (tasks in internal review, client decisions to record).
* **Main action:** open a task / advance its status. **Secondary:** filter by client.
* **Empty state:** "Nothing assigned to you" (+ for managers: link to Clients).
* **Error state:** "Your work could not be loaded. Refresh to try again."
* **Permissions:** shows only rows RLS returns. **Mobile:** single column cards.
* **Effort saved:** one screen replaces checking dashboard, follow-ups and (outside tools) task lists.

### Clients → Client page
* **Primary user:** manager (designers/editors see clients only through their tasks).
* **Purpose:** one place per client: contact, notes, source lead, projects.
* **Main action:** create project. **Secondary:** edit client, archive.
* **Empty state:** "No clients yet. Convert a won lead from Sales."
* **Mobile:** list of cards; client page sections stacked.

### Project page
* **Primary user:** manager; assignees see projects they have tasks in.
* **Most important information:** brief, due date, tasks by status (compact board or grouped list).
* **Main action:** add task (title, type, assignee, due date, brief, reference links).
* **Empty state:** "No tasks yet. Add the first deliverable."

### Task page
* **Primary user:** the assignee (designer / editor) and the manager.
* **Most important information:** brief, due date, reference links, status, feedback thread, delivery link.
* **Main actions (by status and role):** Start · Submit for review · (manager) Approve internally / Request changes ·
  (manager) Record client decision · Mark delivered.
* **Secondary:** add comment, add link.
* **Mobile:** full-width; actions as a sticky bottom bar.

### Sales
Existing Leads list and Pipeline board as two views of one section; "Create client" action on a won lead with a
confirmed contract.

### Settings
Profile, language, Team (admins). Templates card removed until implemented.

## 3. Principles applied
* Progressive disclosure: optional fields collapsed; advanced actions only for the role that can use them.
* No dashboard overload: My Work shows actionable lists, not every metric.
* Information that belongs together stays together (projects inside clients, tasks inside projects).
