// HouseMedia CRM — browser end-to-end test against the app running on Supabase LOCAL.
//
//   npm run start:local          (in another terminal: production build on http://localhost:3000)
//   npm run test:e2e:app
//
// Signs in as the local test admin e2e-admin@example.com (created and reset by e2e/lib/local-accounts.mjs; the real
// local admin owner.local@example.com is never touched). The local database must already have its first admin
// (see README, "First administrator").
//
// Drives the installed Microsoft Edge (playwright-core, no browser download). Refuses to run unless the
// Supabase API is local. Keys and passwords are never printed.
//
// Local state this test leaves on purpose (the database forbids deleting them):
//   * one invited member per run (deactivated at the end) and their accepted invitation;
//   * the e2e test accounts (active, random passwords reset on each run).
// Leads, clients, follow-ups and activity created by the run are deleted at the end (trusted local session).

import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright-core";
import { ensureTestAccount, lit, localSql as sql, localStatus } from "./lib/local-accounts.mjs";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";

const status = localStatus();
if (!["127.0.0.1", "localhost"].includes(new URL(BASE).hostname)) throw new Error("App URL is not local");

let count = 0;
let failed = 0;
function check(condition, description, detail) {
  count += 1;
  if (condition) console.log(`ok ${count} - ${description}`);
  else {
    failed += 1;
    console.log(`not ok ${count} - ${description}`);
    if (detail !== undefined) console.log(`#   got: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
  }
}

// Data sections stream in behind Suspense: wait for an element instead of reading the page once.
const appears = (locator, timeout = 10000) => locator.waitFor({ state: "visible", timeout }).then(() => true, () => false);

const newPassword = () => `E2e-${randomUUID()}`;
const tag = randomUUID().slice(0, 6);
const MEMBER = `e2e-member-${tag}@example.com`;
const ALPHA = `E2E Alpha ${tag}`;
const BETA = `E2E Beta ${tag}`;
const GAMMA = `E2E Gamma ${tag}`;

async function mailLink(email, type = "invite") {
  const mail = status.MAILPIT_URL ?? status.INBUCKET_URL;
  for (let i = 0; i < 40; i += 1) {
    const res = await fetch(`${mail}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
    const list = await res.json();
    const message = list.messages?.[0];
    if (message) {
      const full = await (await fetch(`${mail}/api/v1/message/${message.ID}`)).json();
      const href = full.HTML.match(new RegExp(`href="([^"]*token_hash=[^"]*type=${type})"`))?.[1];
      if (href) return href.replaceAll("&amp;", "&");
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`no ${type} email for ${email}`);
}

async function signIn(page, email, password) {
  await page.goto(`${BASE}/en/login`);
  await page.fill("#email", email);
  await page.fill("#password", password);
  await Promise.all([page.waitForURL((url) => !url.pathname.endsWith("/login"), { timeout: 15000 }), page.click("button[type=submit]")]);
}

async function acceptInvitation(page, email, password) {
  await page.goto(await mailLink(email));
  await page.waitForURL(/\/auth\/set-password$/, { timeout: 15000 });
  await page.fill("#password", password);
  await page.fill("#confirm", password);
  await Promise.all([page.waitForURL((url) => !url.pathname.includes("set-password"), { timeout: 15000 }), page.click("button[type=submit]")]);
}

const tomorrowAt = (hour) => {
  const d = new Date(Date.now() + 24 * 3600 * 1000 + 3 * 3600 * 1000); // Riyadh is UTC+3
  return `${d.toISOString().slice(0, 10)}T${String(hour).padStart(2, "0")}:00`;
};

if (sql("select count(*) from private.bootstrap_state") !== "1") {
  console.error("The local database has no first administrator yet. Follow README → First administrator, then rerun.");
  process.exit(1);
}
const ADMIN = await ensureTestAccount(status, "e2e-admin@example.com", ["admin"]);

// E2E_BROWSER_CHANNEL: "msedge" (default) or "chrome" — both drive the installed browser, no download.
const browser = await chromium.launch({ channel: process.env.E2E_BROWSER_CHANNEL ?? "msedge", headless: true });
let memberPassword = newPassword();

try {
  const anon = await (await browser.newContext()).newPage();
  const admin = await (await browser.newContext()).newPage();
  const member = await (await browser.newContext()).newPage();

  // ---- Unauthenticated access ------------------------------------------------------------------------
  await anon.goto(`${BASE}/en/leads`);
  check(new URL(anon.url()).pathname === "/en/login" && new URL(anon.url()).searchParams.get("next") === "/leads",
    "U1 an anonymous visitor is redirected from /leads to the login page", anon.url());
  const pageHtml = await (await fetch(`${BASE}/en/settings/team`, { redirect: "manual" })).status;
  check(pageHtml === 307 || pageHtml === 308, "U2 protected pages answer with a redirect, not content", pageHtml);

  await anon.goto(`${BASE}/en/login`);
  await anon.fill("#email", ADMIN.email);
  await anon.fill("#password", "Wrong-password-123");
  await anon.click("button[type=submit]");
  await anon.getByText("The email or password is incorrect.").waitFor({ timeout: 10000 });
  check(true, "U3 a wrong password shows a clear error");

  // ---- Admin signs in ---------------------------------------------------------------------------------
  // (The first-admin bootstrap itself is covered by pgTAP A3–A6 and the multi-session race R1.)
  await signIn(admin, ADMIN.email, ADMIN.password);
  check(new URL(admin.url()).pathname === "/en", "B2 the admin signs in and reaches the home page", admin.url());

  // ---- Team: invite a member through the UI ---------------------------------------------------------
  await admin.goto(`${BASE}/en/settings/team`);
  await admin.fill("#invite-email", MEMBER);
  await admin.selectOption("#invite-role", "member");
  await admin.getByRole("button", { name: "Send invitation" }).click();
  await admin.getByText("Invitation sent.").waitFor({ timeout: 15000 });
  const invitationRow = admin.locator("tr", { hasText: MEMBER });
  check((await invitationRow.innerText()).includes("Pending"), "T1 the admin invites a member; the invitation shows as pending");

  await acceptInvitation(member, MEMBER, memberPassword);
  check(new URL(member.url()).pathname === "/en", "T2 the invitee accepts, sets a password and is active", member.url());
  const memberId = sql(`select id from public.profiles where email = ${lit(MEMBER)}`);
  check(sql(`select string_agg(role::text, ',' order by role) from public.user_roles where user_id = ${lit(memberId)}`) === "member",
    "T3 the member has only the invited role");
  await admin.reload();
  check((await admin.locator("tr", { hasText: MEMBER }).innerText()).includes("Accepted"), "T4 the invitation now shows as accepted");

  await member.goto(`${BASE}/en/settings/team`);
  check(await appears(member.getByText("Administrators only")), "T5 a member sees no team administration");

  // ---- Password reset ("Forgot your password?") ----------------------------------------------------------
  const neutral = "If an account exists for this email";
  const resetPage = await (await browser.newContext()).newPage();
  await resetPage.goto(`${BASE}/en/login`);
  await resetPage.getByRole("link", { name: "Forgot your password?" }).click();
  await resetPage.waitForURL(/\/en\/forgot-password$/, { timeout: 15000 });
  await resetPage.fill("#email", `nobody-${tag}@example.com`);
  await resetPage.getByRole("button", { name: "Send reset link" }).click();
  check(await appears(resetPage.getByText(neutral)), "PR1 an unknown address gets the same neutral answer (no account discovery)");
  await resetPage.reload();
  await resetPage.fill("#email", MEMBER);
  await resetPage.getByRole("button", { name: "Send reset link" }).click();
  check(await appears(resetPage.getByText(neutral)), "PR2 a member requests a reset link");
  const resetLink = await mailLink(MEMBER, "recovery");
  check(new URL(resetLink).origin === new URL(BASE).origin && new URL(resetLink).pathname === "/en/auth/confirm",
    "PR3 the emailed link points at this site's confirm route", new URL(resetLink).pathname);
  await resetPage.goto(resetLink);
  await resetPage.waitForURL(/\/auth\/set-password$/, { timeout: 15000 });
  memberPassword = newPassword();
  await resetPage.fill("#password", memberPassword);
  await resetPage.fill("#confirm", memberPassword);
  await Promise.all([resetPage.waitForURL((url) => !url.pathname.includes("set-password"), { timeout: 15000 }), resetPage.click("button[type=submit]")]);
  check(new URL(resetPage.url()).pathname === "/en", "PR4 the link lets the member choose a new password and continue", resetPage.url());
  await resetPage.context().close();
  const reuse = await (await browser.newContext()).newPage();
  await reuse.goto(resetLink);
  await reuse.waitForURL(/\/login/, { timeout: 15000 }).catch(() => {});
  check(new URL(reuse.url()).searchParams.get("error") === "link" && await appears(reuse.getByText("This link is invalid or has expired")),
    "PR5 a reset link works only once", reuse.url());
  await signIn(reuse, MEMBER, memberPassword);
  check(new URL(reuse.url()).pathname === "/en", "PR6 the member signs in with the new password", reuse.url());
  await reuse.context().close();

  // ---- Leads: create, persist, edit ------------------------------------------------------------------
  await admin.goto(`${BASE}/en/leads/new`);
  await admin.fill("#company_name", ALPHA);
  await admin.fill("#contact_name", "Khalid");
  await admin.fill("#email", `alpha-${tag}@example.com`);
  await admin.fill("#city", "Riyadh");
  await admin.selectOption("#source", "instagram");
  await admin.getByLabel("Paid advertising").check();
  await Promise.all([admin.waitForURL(/\/en\/leads\/[0-9a-f-]{36}$/, { timeout: 15000 }), admin.getByRole("button", { name: "Create lead" }).click()]);
  const alphaUrl = admin.url();
  await admin.reload();
  check((await admin.locator("h1").innerText()) === ALPHA, "L1 a lead is created and persists after refresh");

  await admin.goto(`${BASE}/en/leads/new`);
  await admin.fill("#company_name", BETA);
  await admin.fill("#city", "Jeddah");
  await admin.selectOption("#owner_id", memberId);
  await Promise.all([admin.waitForURL(/\/en\/leads\/[0-9a-f-]{36}$/, { timeout: 15000 }), admin.getByRole("button", { name: "Create lead" }).click()]);
  const betaUrl = admin.url();
  const betaId = betaUrl.split("/").pop();
  const alphaId = alphaUrl.split("/").pop();
  check(sql(`select owner_id::text || '|' || created_by::text || '|' || sourced_by::text from public.leads where id = ${lit(betaId)}`)
    === `${memberId}|${ADMIN.id}|${ADMIN.id}`,
    "L2 an admin assigns a lead to a member; created_by and sourced_by stay the admin");

  await admin.goto(`${alphaUrl}/edit`);
  await admin.fill("#city", "Dammam");
  await Promise.all([admin.waitForURL(/notice=saved/, { timeout: 15000 }), admin.getByRole("button", { name: "Save changes" }).click()]);
  await admin.goto(alphaUrl);
  check(await appears(admin.getByText("Dammam").first()), "L3 an edit persists after refresh");

  // ---- Visibility -----------------------------------------------------------------------------------
  await member.goto(`${BASE}/en/leads?q=${tag}`);
  const memberRows = await member.locator("tbody tr").allInnerTexts();
  check(memberRows.length === 1 && memberRows[0].includes(BETA), "V1 a member sees only the lead they own", memberRows);
  await member.goto(alphaUrl);
  check((await member.locator("h1").innerText()).includes("Page not found"), "V2 opening another lead's URL shows not found");

  // ---- Search, filters, sorting ----------------------------------------------------------------------
  await admin.goto(`${BASE}/en/leads`);
  await admin.fill('input[type="search"]', `alpha ${tag}`);
  await admin.waitForURL(/[?&]q=/, { timeout: 10000 });
  await admin.waitForFunction((name) => document.querySelector("tbody")?.innerText.includes(name), ALPHA, { timeout: 10000 });
  const searched = await admin.locator("tbody tr").allInnerTexts();
  check(searched.length === 1 && searched[0].includes(ALPHA), "S1 debounced search queries the database", searched);
  await admin.goto(`${BASE}/en/leads?q=${tag}&city=jeddah`);
  const byCity = await admin.locator("tbody tr").allInnerTexts();
  check(byCity.length === 1 && byCity[0].includes(BETA), "S2 the city filter narrows results", byCity);
  await admin.goto(`${BASE}/en/leads?q=${tag}&source=instagram&service=paid_advertising`);
  const bySource = await admin.locator("tbody tr").allInnerTexts();
  check(bySource.length === 1 && bySource[0].includes(ALPHA), "S3 source and service filters combine", bySource);
  await admin.goto(`${BASE}/en/leads?q=${tag}&sort=name`);
  const sorted = await admin.locator("tbody tr td:first-child a").allInnerTexts();
  check(sorted.join("|") === `${ALPHA}|${BETA}`, "S4 sorting by company name", sorted);
  check(await appears(admin.getByRole("button", { name: /Remove filter/ }).first()), "S5 active filters are shown and removable");

  // ---- Pipeline --------------------------------------------------------------------------------------
  await admin.goto(`${BASE}/en/pipeline`);
  const card = admin.locator("li", { has: admin.getByRole("link", { name: ALPHA, exact: true }) }).last();
  await card.locator("summary").click();
  await card.locator("select").selectOption("contacted");
  await card.locator('input[name="note"]').fill("Called the office");
  await card.getByRole("button", { name: "Move lead" }).click();
  // On success the card re-renders in its new column (its form, and message, go with it): wait for the data.
  for (let i = 0; i < 30 && sql(`select stage from public.leads where id = ${lit(alphaId)}`) !== "contacted"; i += 1) {
    await new Promise((r) => setTimeout(r, 500));
  }
  await admin.reload();
  const contactedColumn = admin.locator("ol > li", { has: admin.locator("h2", { hasText: "Contacted" }) });
  check(await appears(contactedColumn.getByRole("link", { name: ALPHA, exact: true })), "P1 a stage change from the pipeline persists");
  check(sql(`select from_stage || '>' || to_stage || '|' || note from public.lead_stage_history where lead_id = ${lit(alphaId)} and from_stage is not null`)
    === "new>contacted|Called the office", "P2 the stage history records the change and the note");
  await admin.goto(alphaUrl);
  check(await appears(admin.getByText("New → Contacted")), "P3 the stage history is shown on the lead");

  // ---- Collaborators and follow-ups ------------------------------------------------------------------
  await admin.selectOption("#collaborator", memberId);
  await admin.getByRole("button", { name: "Add collaborator" }).click();
  await admin.getByText("Collaborator added.").waitFor({ timeout: 15000 });

  await admin.getByText("Add follow-up").click();
  await admin.fill("#fu-title", `Send proposal ${tag}`);
  await admin.fill("#fu-due", tomorrowAt(10));
  await admin.selectOption("#fu-assignee", memberId);
  await admin.getByRole("button", { name: "Create", exact: true }).click();
  await admin.getByText("Follow-up created.").waitFor({ timeout: 15000 });
  check(sql(`select assigned_to::text from public.follow_ups where title = ${lit(`Send proposal ${tag}`)}`) === memberId,
    "F1 a follow-up is created and assigned to a collaborator");

  await member.goto(`${BASE}/en/follow-ups?view=upcoming`);
  const item = member.locator("li", { hasText: `Send proposal ${tag}` });
  check(await appears(item), "F2 the assignee sees it under their follow-ups");
  check(await item.getByText("Edit or reassign").count() === 0, "F3 the assignee is offered the status only, not edit or reassign");
  await item.locator("select").selectOption("completed");
  await item.getByRole("button", { name: "Update" }).click();
  // A completed follow-up leaves the "upcoming" view when the page refreshes: wait for the data.
  const completion = () => sql(`select status || '|' || (completed_by = ${lit(memberId)}) from public.follow_ups where title = ${lit(`Send proposal ${tag}`)}`);
  for (let i = 0; i < 30 && completion() !== "completed|true"; i += 1) await new Promise((r) => setTimeout(r, 500));
  check(completion() === "completed|true", "F4 the assignee completes it; completion is stamped");
  await member.goto(`${BASE}/en/follow-ups?view=completed`);
  check(await appears(member.locator("li", { hasText: `Send proposal ${tag}` })), "F5 it appears under completed follow-ups");
  check(sql(`select count(*) from public.lead_activities where kind = 'follow_up_completed' and lead_id = ${lit(alphaId)}`) === "1",
    "F6 the completion is on the lead's timeline once");

  // ---- Database rejects what the UI does not offer (member session, real PostgREST) -------------------
  const memberApi = createClient(status.API_URL, status.PUBLISHABLE_KEY ?? status.ANON_KEY, { auth: { persistSession: false } });
  await memberApi.auth.signInWithPassword({ email: MEMBER, password: memberPassword });
  const r1 = await memberApi.from("follow_ups").update({ due_at: new Date().toISOString() }).eq("title", `Send proposal ${tag}`).select("id");
  check(r1.error?.message?.includes("only change the status"), "R1 the assignee cannot change the due date", r1.error?.message);
  const r2 = await memberApi.from("follow_ups").update({ assigned_to: ADMIN.id }).eq("title", `Send proposal ${tag}`).select("id");
  check(Boolean(r2.error), "R2 the assignee cannot reassign the follow-up", r2.error?.message);
  const r3 = await memberApi.from("leads").update({ owner_id: memberId }).eq("id", alphaId).select("id");
  check(r3.error?.message?.includes("change the lead owner"), "R3 a collaborator cannot take ownership", r3.error?.message);
  const r4 = await memberApi.from("account_invitations").insert({ email: `x-${tag}@example.com` }).select("id");
  check(Boolean(r4.error), "R4 a member cannot create invitations", r4.error?.message);
  const r5 = await memberApi.from("profiles").update({ status: "deactivated" }).eq("id", memberId).select("id");
  check(Boolean(r5.error), "R5 a member cannot change their own account status", r5.error?.message);
  const r6 = await memberApi.from("user_roles").insert({ user_id: memberId, role: "admin" });
  check(Boolean(r6.error), "R6 a member cannot grant themselves admin", r6.error?.message);
  const r7 = await memberApi.from("leads").delete().eq("id", betaId).select("id");
  check(Boolean(r7.error), "R7 leads cannot be deleted", r7.error?.message);
  await memberApi.auth.signOut();

  // ---- Arabic / RTL ----------------------------------------------------------------------------------
  await admin.goto(`${BASE}/ar/leads?q=${tag}`);
  check((await admin.getAttribute("html", "dir")) === "rtl" && (await admin.locator("h1").innerText()) === "العملاء المحتملون",
    "I1 the Arabic interface renders right-to-left with translated text");
  await admin.goto(`${BASE}/ar/pipeline`);
  check(await appears(admin.locator("h2", { hasText: "تم التواصل" })), "I2 pipeline stages are translated");

  // ---- D-1 Clients: convert a won lead from its page ----------------------------------------------------
  const gammaId = sql(`insert into public.leads (company_name, contact_name, email, city, country_code, owner_id, created_by, sourced_by)
    values (${lit(GAMMA)}, 'Noura', ${lit(`noura-${tag}@example.com`)}, 'Khobar', 'SA', ${lit(ADMIN.id)}, ${lit(ADMIN.id)}, ${lit(ADMIN.id)}) returning id;`).split("\n")[0];
  sql(`update public.leads set stage = 'won', contract_confirmed_at = now() where id = ${lit(gammaId)};`);
  await admin.goto(`${BASE}/en/leads/${gammaId}`);
  await admin.getByRole("button", { name: "Create client" }).click();
  await Promise.all([
    admin.waitForURL(/\/en\/clients\/[0-9a-f-]{36}\?notice=created$/, { timeout: 15000 }),
    admin.locator("dialog[open]").getByRole("button", { name: "Create client" }).click(),
  ]);
  const gammaClientUrl = admin.url().split("?")[0];
  check(await appears(admin.getByText("Client created.")) && await appears(admin.getByRole("heading", { level: 1, name: GAMMA })),
    "C1 an admin converts a won lead with a confirmed contract from the lead page");
  check((await admin.inputValue("#email")) === `noura-${tag}@example.com` && (await admin.inputValue("#contact_name")) === "Noura",
    "C2 the client's contact details were copied from the lead");
  await admin.goto(`${BASE}/en/leads/${gammaId}`);
  check(await appears(admin.getByRole("link", { name: "Open client" })), "C3 the lead now links to its client instead of offering a second conversion");
  check(await appears(admin.getByText("created a client from this lead")), "C4 the conversion is on the lead's timeline");
  await member.goto(`${BASE}/en/clients`);
  check(await appears(member.getByText("Clients you work on will appear here.")), "C5 a member without tasks sees no clients");
  await member.goto(gammaClientUrl);
  check((await member.locator("h1").innerText()).includes("Page not found"), "C6 a member cannot open a client they do not work for");

  // ---- D-2 Projects and tasks -----------------------------------------------------------------------
  const PROJECT = `E2E Launch ${tag}`;
  const TASK = `E2E Poster ${tag}`;
  await admin.goto(gammaClientUrl);
  await admin.getByText("New project").click();
  await admin.fill("#new-project-name", PROJECT);
  await admin.fill("#new-project-brief", "Villa launch, Instagram first");
  await Promise.all([admin.waitForURL(/\/en\/projects\/[0-9a-f-]{36}$/, { timeout: 15000 }), admin.getByRole("button", { name: "Create project" }).click()]);
  check(await appears(admin.getByRole("heading", { level: 1, name: PROJECT })), "D2a the admin creates a project from the client page");
  await admin.getByText("Add task", { exact: true }).click();
  await admin.fill("#new-task-title", TASK);
  await admin.selectOption("#new-task-kind", "design");
  await admin.selectOption("#new-task-assignee", memberId);
  await admin.fill("#new-task-due", "2030-02-20");
  await admin.fill("#new-task-brief", "Square post, brand colours");
  await admin.getByRole("button", { name: "Create task" }).click();
  check(await appears(admin.getByRole("link", { name: new RegExp(TASK) })), "D2b the admin assigns a task to the member");

  await member.goto(`${BASE}/en/clients`);
  check(await appears(member.getByRole("link", { name: new RegExp(GAMMA) })), "D2c the member now sees the client of their task");
  await member.goto(gammaClientUrl);
  await appears(member.getByRole("heading", { level: 1, name: GAMMA }));
  check(await member.getByText("Contact (administrators only)").count() === 0 && await member.getByText(`noura-${tag}@example.com`).count() === 0,
    "D2d the member sees no client contact details");
  await member.getByRole("link", { name: new RegExp(PROJECT) }).click();
  await member.getByRole("link", { name: new RegExp(TASK) }).click();
  check(await appears(member.getByText("Square post, brand colours")), "D2e the member opens the task and reads the brief");
  check(await member.getByText("Edit or reassign").count() === 0, "D2f the member is not offered edit or reassign");
  const taskId = member.url().split("/").pop();
  await member.getByRole("button", { name: "Start working" }).click();
  await appears(member.getByRole("button", { name: "Submit for review" }));
  await member.getByRole("button", { name: "Submit for review" }).click();
  for (let i = 0; i < 30 && sql(`select status from public.tasks where id = ${lit(taskId)}`) !== "internal_review"; i += 1) {
    await new Promise((r) => setTimeout(r, 500));
  }
  check(sql(`select status from public.tasks where id = ${lit(taskId)}`) === "internal_review", "D2g the member starts the task and submits it for review");
  await member.reload();
  check(await appears(member.getByText("Waiting for the administrator's review.")), "D2h the task page shows who acts next");

  // ---- D-3 Review, client approval and delivery ------------------------------------------------------
  const taskStatus = () => sql(`select status from public.tasks where id = ${lit(taskId)}`);
  const waitStatus = async (expected) => {
    for (let i = 0; i < 30 && taskStatus() !== expected; i += 1) await new Promise((r) => setTimeout(r, 500));
    return taskStatus() === expected;
  };
  const taskUrl = `${BASE}/en/tasks/${taskId}`;
  await admin.goto(taskUrl);
  await admin.fill("#note-request_changes", "Use the villa photo as the background");
  await admin.getByRole("button", { name: "Request changes" }).click();
  check(await waitStatus("changes_requested"), "D3a the admin requests internal changes with a note");
  await member.reload();
  check(await appears(member.getByText("Changes requested · Internal").first()) && await appears(member.getByText("Use the villa photo as the background").first()),
    "D3b the member sees the change request and its source");
  await member.fill("#blocked-reason", "Waiting for the villa photo");
  await member.getByRole("button", { name: "Mark as blocked" }).click();
  check(await appears(member.getByText("Blocked: Waiting for the villa photo")), "D3c the member marks the task blocked and the reason is shown");
  await member.getByRole("button", { name: "Clear blocker" }).click();
  check(await appears(member.getByText("Blocker cleared.")) && sql(`select coalesce(blocked_reason, '-') from public.tasks where id = ${lit(taskId)}`) === "-",
    "D3d the member clears the blocker");
  await member.getByRole("button", { name: "Resume work" }).click();
  await appears(member.getByRole("button", { name: "Submit for review" }));
  await member.getByRole("button", { name: "Submit for review" }).click();
  check(await waitStatus("internal_review"), "D3e the member resumes and resubmits");

  await admin.reload();
  await admin.getByRole("button", { name: "Approve and send to client" }).click();
  check(await waitStatus("client_review"), "D3f the admin approves internally and sends it to the client");
  await admin.reload();
  await admin.fill("#note-client_approved", "Approved by Noura on WhatsApp");
  await admin.getByRole("button", { name: "Record client approval" }).click();
  check(await waitStatus("approved"), "D3g the admin records the client's approval");

  await member.reload();
  await member.fill("#url-deliver", "not a link");
  check(await member.locator("#url-deliver").evaluate((el) => !el.checkValidity()), "D3h an invalid final link is refused by the form");
  await member.fill("#url-deliver", `https://drive.example/${tag}/final.png`);
  await member.getByRole("button", { name: "Mark delivered" }).click();
  check(await waitStatus("delivered"), "D3i the member delivers with the final link");
  await member.reload();
  check(await appears(member.getByRole("link", { name: new RegExp(`drive.example/${tag}/final.png`) }).first()), "D3j the final link is shown on the task");
  check(await member.getByRole("button", { name: "Reopen" }).count() === 0, "D3k the member is not offered reopen");
  await admin.reload();
  check(await appears(admin.getByRole("button", { name: "Reopen" })), "D3l the admin is offered reopen on a delivered task");
  await admin.getByRole("button", { name: "Reopen" }).click();
  const reopenDialog = admin.locator("dialog[open]");
  await reopenDialog.locator("#source-reopen").selectOption("client");
  await reopenDialog.locator("#note-reopen").fill("Client spotted a typo in the price");
  await reopenDialog.getByRole("button", { name: "Reopen" }).click();
  check(await waitStatus("changes_requested") && sql(`select changes_source from public.tasks where id = ${lit(taskId)}`) === "client",
    "D3m the admin reopens the delivered task (client feedback, with a reason)");
  await admin.reload();
  check(await appears(admin.getByText("Previous delivery — the task was reopened and will be delivered again.")),
    "D3n after reopening, the earlier final link is kept and marked as a previous delivery");

  // ---- D-4 My Work and navigation --------------------------------------------------------------------
  const navLinks = async (page) => (await page.getByRole("navigation", { name: "Main navigation" }).first().getByRole("link").allInnerTexts()).map((s) => s.trim());
  await member.goto(`${BASE}/en`);
  check(await appears(member.getByRole("heading", { level: 1, name: "My Work" })), "D4a the home page is My Work");
  check(JSON.stringify(await navLinks(member)) === JSON.stringify(["My Work", "Clients", "Sales", "Settings"]),
    "D4b navigation is My Work · Clients · Sales · Settings", await navLinks(member));
  const changesGroup = member.locator("section", { has: member.getByRole("heading", { name: /^Changes requested/ }) });
  check(await appears(changesGroup.getByRole("link", { name: new RegExp(TASK) })), "D4c the member sees the reopened task under Changes requested");
  check(await member.getByText(/^Waiting for me/).count() === 0 && await member.getByText(/^Approved — ready to deliver/).count() === 0,
    "D4d a member gets no manager queues");
  await member.getByRole("link", { name: new RegExp(TASK) }).first().click();
  check(await appears(member.getByRole("heading", { level: 1, name: TASK })), "D4e My Work opens the task");

  await admin.goto(`${BASE}/en`);
  check(await appears(admin.getByText(/^Waiting for me \(\d+\)/)) && await appears(admin.getByText(/^Approved — ready to deliver \(\d+\)/)),
    "D4f the admin's My Work shows the review and delivery queues");
  await admin.getByRole("navigation", { name: "Main navigation" }).first().getByRole("link", { name: "Sales" }).click();
  await admin.waitForURL(/\/en\/sales$/, { timeout: 15000 });
  await appears(admin.getByRole("heading", { level: 1, name: "Sales overview" }));
  const figures = ["Active leads", "New leads (7 days)", "My follow-ups due today", "My overdue follow-ups"];
  const shown = await Promise.all(figures.map(async (label) => {
    const card = admin.locator("dl a", { has: admin.getByText(label, { exact: true }) });
    return await appears(card) && /^\d+$/.test((await card.locator("dd").innerText()).trim());
  }));
  check(shown.every(Boolean) && await appears(admin.getByText("Active leads by stage", { exact: true })),
    "D4g the former dashboard figures (four metrics with numbers, leads by stage) are on the Sales overview", shown);
  const salesTabs = admin.getByRole("navigation", { name: "Sales sections" });
  await salesTabs.getByRole("link", { name: "Pipeline" }).click();
  await admin.waitForURL(/\/en\/pipeline$/, { timeout: 15000 });
  check(await appears(admin.getByRole("navigation", { name: "Sales sections" }).getByRole("link", { name: "Pipeline" }))
    && await admin.getByRole("navigation", { name: "Main navigation" }).first().getByRole("link", { name: "Sales" }).getAttribute("aria-current") === "page",
    "D4h sales routes keep their URLs and sit under Sales");
  for (const path of ["/en/leads", "/en/leads/new", "/en/follow-ups"]) {
    const res = await admin.goto(`${BASE}${path}`);
    check(res?.status() === 200 && await appears(admin.getByRole("navigation", { name: "Sales sections" })), `D4i ${path} still works inside the Sales area`);
  }

  // Mobile (390 px): no horizontal scrolling; menu and task actions are reachable.
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await member.context().storageState() })).newPage();
  const noSideScroll = () => phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  await phone.goto(`${BASE}/en`);
  await appears(phone.getByRole("heading", { level: 1, name: "My Work" }));
  check(await noSideScroll(), "M1 My Work fits a 390 px screen without horizontal scrolling");
  await phone.getByRole("button", { name: "Open menu" }).click();
  check(await appears(phone.getByRole("link", { name: "Sales" }).last()), "M2 the mobile menu opens with the navigation");
  const drawer = await phone.getByRole("dialog").evaluate((d) => {
    const panel = d.lastElementChild.getBoundingClientRect();
    return { coversScreen: d.getBoundingClientRect().height >= window.innerHeight - 1, panelHeight: Math.round(panel.height) };
  });
  check(drawer.coversScreen && drawer.panelHeight >= 844 - 1, "M2b the mobile menu covers the whole screen (not trapped in the header)", drawer);
  await phone.keyboard.press("Escape");
  await phone.goto(taskUrl);
  await appears(phone.getByRole("heading", { level: 1, name: TASK }));
  const stickyNext = phone.getByRole("link", { name: "Next step" });
  check(await noSideScroll() && await appears(stickyNext) && await stickyNext.isVisible(), "M3 the task page fits 390 px and keeps a Next step shortcut on screen");
  await stickyNext.click();
  check(await appears(phone.getByRole("button", { name: "Resume work" })), "M4 the shortcut reaches the task actions");
  for (const path of ["/en/sales", "/en/clients", "/en/follow-ups"]) {
    await phone.goto(`${BASE}${path}`);
    await phone.waitForLoadState("networkidle");
    check(await noSideScroll(), `M5 ${path} fits 390 px`);
  }
  await phone.context().close();

  // The admin's wide screens on a phone: tables scroll inside their card, the page itself never scrolls sideways.
  const adminPhone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await admin.context().storageState() })).newPage();
  const projectPath = new URL(await member.locator("nav a[href*='/projects/']").first().getAttribute("href").catch(() => null) ?? "/en", BASE).pathname;
  for (const path of ["/en/settings/team", "/ar/settings/team", "/en/leads", "/en/pipeline", projectPath, `/ar${new URL(taskUrl).pathname.slice(3)}`]) {
    await adminPhone.goto(`${BASE}${path}`);
    await adminPhone.waitForLoadState("networkidle");
    check(await adminPhone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `M6 ${path} fits 390 px for the admin`);
  }
  await adminPhone.context().close();

  // ---- Theme (light / dark / system) and logo ------------------------------------------------------------
  const themeOf = (page) => page.evaluate(() => document.documentElement.getAttribute("data-theme"));
  const consoleProblems = [];
  const watch = (page) => {
    page.on("console", (m) => { if ((m.type() === "error" && !m.text().includes("404")) || /hydrat/i.test(m.text())) consoleProblems.push(m.text().slice(0, 160)); });
    page.on("pageerror", (e) => consoleProblems.push(e.message.slice(0, 160)));
    return page;
  };
  const lightFirst = watch(await (await browser.newContext({ colorScheme: "light" })).newPage());
  await lightFirst.goto(`${BASE}/en/login`);
  check(await themeOf(lightFirst) === "light", "TH1 a first visit with a light system preference shows the light theme", await themeOf(lightFirst));
  const loginLogo = lightFirst.getByRole("img", { name: "House Media" }).first();
  check(await appears(loginLogo) && await loginLogo.evaluate((img) => img.complete && img.naturalWidth > 0 && !img.src.includes("light")),
    "TH2 the sign-in page shows the official logo (dark ink on the light theme)");
  await lightFirst.context().close();

  const darkContext = await browser.newContext({ colorScheme: "dark", storageState: await admin.context().storageState() });
  const themed = watch(await darkContext.newPage());
  await themed.goto(`${BASE}/en/login`);
  check(await themeOf(themed) === "dark", "TH3 a first visit with a dark system preference shows the dark theme", await themeOf(themed));
  await themed.goto(`${BASE}/en`);
  const visibleLogo = themed.locator("aside img:visible").first();
  check(await visibleLogo.evaluate((img) => img.src.includes("mark-light") && img.naturalWidth > 0),
    "TH4 the navigation shows the logo's light ink on the dark theme");
  // Choose Light in the header menu: applied at once, kept after reload and navigation.
  const themeButton = themed.getByRole("button", { name: "Theme" });
  await themeButton.click();
  await themed.locator("header").getByText("Light", { exact: true }).click(); // the visible label, as a user does
  check(await themeOf(themed) === "light", "TH5 choosing Light in the header switches the page immediately", await themeOf(themed));
  await themed.keyboard.press("Escape");
  await themed.reload();
  check(await themeOf(themed) === "light", "TH6 the choice survives a reload (even though the system prefers dark)");
  await themed.goto(`${BASE}/en/clients`);
  check(await themeOf(themed) === "light", "TH7 the choice is kept when navigating");
  // Settings and the header stay in sync.
  await themed.goto(`${BASE}/en/settings`);
  const settingsLight = themed.locator("main").getByRole("radio", { name: "Light" });
  check(await settingsLight.isChecked(), "TH8 Settings shows the choice made in the header");
  await themed.locator("main").getByText("Dark", { exact: true }).click();
  await themeButton.click();
  check(await themeOf(themed) === "dark" && await themed.locator("header").getByRole("radio", { name: "Dark" }).isChecked(),
    "TH9 choosing Dark in Settings switches the page and the header menu at once");
  // System follows the operating system, live.
  await themed.locator("header").getByText("System", { exact: true }).click();
  await themed.keyboard.press("Escape");
  await themed.emulateMedia({ colorScheme: "light" });
  const followedLight = await themed.waitForFunction(() => document.documentElement.getAttribute("data-theme") === "light", null, { timeout: 5000 }).then(() => true, () => false);
  await themed.emulateMedia({ colorScheme: "dark" });
  const followedDark = await themed.waitForFunction(() => document.documentElement.getAttribute("data-theme") === "dark", null, { timeout: 5000 }).then(() => true, () => false);
  check(followedLight && followedDark, "TH10 System follows the operating system's light/dark switch while the page is open");
  // Keyboard: the menu opens, focus lands on the selected choice, arrows change it, Escape closes and returns focus.
  await themeButton.focus();
  await themed.keyboard.press("Enter");
  const focusedChoice = await themed.evaluate(() => document.activeElement?.getAttribute("type") === "radio" && document.activeElement?.checked);
  await themed.keyboard.press("ArrowUp"); // System → Dark (the stored preference proves the change; both resolve to dark here)
  const afterArrow = await themed.evaluate(() => localStorage.getItem("hm-theme"));
  await themed.keyboard.press("Escape");
  const focusBack = await themed.evaluate(() => document.activeElement?.getAttribute("aria-label") === "Theme");
  check(focusedChoice && afterArrow === "dark" && focusBack && await themed.locator("header").getByRole("radio", { name: "Dark" }).count() === 0,
    "TH11 the theme menu works with the keyboard (focus on the choice, arrows, Escape returns focus)", { focusedChoice, afterArrow, focusBack });
  // The choice survives sign-out and sign-in; Arabic (RTL) and the 404 page are themed too.
  await Promise.all([themed.waitForURL(/\/en\/login$/, { timeout: 15000 }), themed.getByRole("button", { name: "Sign out" }).click()]);
  check(await themeOf(themed) === "dark", "TH12 the theme is kept on the sign-in page after signing out");
  await signIn(themed, ADMIN.email, ADMIN.password);
  await themed.goto(`${BASE}/ar/does-not-exist`);
  await themed.waitForLoadState("networkidle");
  check(await themeOf(themed) === "dark" && await themed.evaluate(() => document.documentElement.dir) === "rtl",
    "TH13 after signing in again, Arabic pages and the not-found page use the chosen theme", await themeOf(themed));
  await darkContext.close();
  const icon = await fetch(`${BASE}/icon.png`);
  const favicon = await fetch(`${BASE}/favicon.ico`);
  check(icon.ok && icon.headers.get("content-type") === "image/png" && favicon.ok, "TH14 the House Media app icon and favicon are served",
    [icon.status, icon.headers.get("content-type"), favicon.status]);
  check(consoleProblems.length === 0, "TH15 no console errors or hydration warnings while switching themes", consoleProblems);

  // ---- Deactivation ----------------------------------------------------------------------------------
  // The former A1 browser check (last admin cannot deactivate themselves) needs a single active admin; with the
  // e2e test admin alongside the real one it cannot be reproduced here. The rule is covered by pgTAP E1–E3 and the
  // concurrent races R2–R4 (npm run test:db, npm run test:db:concurrency).
  await admin.goto(`${BASE}/en/settings/team`);

  // Deactivation with an existing session: the member keeps a valid Auth session (and a form opened before
  // the change), which must stop working for every page, Server Action and database request.
  const staleApi = createClient(status.API_URL, status.PUBLISHABLE_KEY ?? status.ANON_KEY, { auth: { persistSession: false } });
  await staleApi.auth.signInWithPassword({ email: MEMBER, password: memberPassword });
  await member.goto(`${BASE}/en/leads/new`);
  await member.fill("#company_name", `E2E Stale ${tag}`);

  const memberRow = admin.locator("li", { hasText: MEMBER });
  await memberRow.getByRole("button", { name: "Deactivate" }).click();
  await admin.locator("dialog[open]").getByRole("button", { name: "Deactivate" }).click();
  await admin.getByText("Account deactivated.").waitFor({ timeout: 15000 });

  const memberCookie = (await member.context().cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
  const raw = async (path) => {
    const res = await fetch(`${BASE}${path}`, { headers: { cookie: memberCookie }, redirect: "manual" });
    return { status: res.status, location: res.headers.get("location") ?? "", body: await res.text() };
  };
  const blocked = await Promise.all(["/en", "/en/leads", `/en/leads/${betaId}`, "/en/follow-ups", "/en/settings/team"].map(raw));
  check(blocked.every((r) => r.status === 307 && new URL(r.location, BASE).pathname === "/en/account"),
    "A2 with an existing session, every protected page redirects to the account page before rendering",
    blocked.map((r) => `${r.status} ${r.location}`));
  check(blocked.every((r) => !r.body.includes(BETA) && !r.body.includes('aria-label="Main navigation"')),
    "A3 no CRM content or app shell is sent to a deactivated session");
  const statusPage = await raw("/en/account");
  check(statusPage.status === 200 && statusPage.body.includes("Your account has been deactivated"),
    "A4 the account page itself loads (no redirect loop)", statusPage.status);
  const loginPage = await raw("/en/login");
  check(loginPage.status === 307 && new URL(loginPage.location, BASE).pathname === "/en/account",
    "A5 the login page sends a deactivated session to the account page (no loop)", `${loginPage.status} ${loginPage.location}`);

  await member.getByRole("button", { name: "Create lead" }).click();
  await member.waitForURL(/\/en\/account$/, { timeout: 15000 }).catch(() => {});
  check(sql(`select count(*) from public.leads where company_name = ${lit(`E2E Stale ${tag}`)}`) === "0",
    "A6 a form opened before deactivation cannot create a lead afterwards");
  check(new URL(member.url()).pathname === "/en/account", "A7 the stale form submission lands on the account page", member.url());

  await member.goto(`${BASE}/en/leads`);
  check(new URL(member.url()).pathname === "/en/account" && (await member.locator("h1").innerText()).includes("deactivated"),
    "A8 navigating as a deactivated member shows the account status page", member.url());

  const staleRead = await staleApi.from("leads").select("id");
  check(!staleRead.error && staleRead.data.length === 0, "A9 the pre-existing access token reads no leads (RLS)", staleRead.error?.message ?? staleRead.data.length);
  const staleWrite = await staleApi.from("lead_activities").insert({ lead_id: betaId, kind: "note", body: "after deactivation" });
  check(Boolean(staleWrite.error), "A10 the pre-existing access token cannot write (RLS)", staleWrite.error?.message);

  await Promise.all([member.waitForURL(/\/en\/login$/, { timeout: 15000 }), member.getByRole("button", { name: "Sign out" }).click()]);
  check(new URL(member.url()).pathname === "/en/login", "A11 a deactivated member can still sign out");

  // ---- Logout ----------------------------------------------------------------------------------------
  await admin.goto(`${BASE}/en`);
  await Promise.all([admin.waitForURL(/\/en\/login$/, { timeout: 15000 }), admin.getByRole("button", { name: "Sign out" }).click()]);
  await admin.goto(`${BASE}/en/leads`);
  check(new URL(admin.url()).pathname === "/en/login", "O1 after signing out, protected pages redirect to login");
} catch (error) {
  failed += 1;
  console.log(`not ok - harness error: ${error.message.split("\n")[0]}`);
} finally {
  await browser.close();
  // Leads are not deletable through the API; a trusted local session removes this run's test leads.
  const testLeads = `select id from public.leads where company_name in (${lit(ALPHA)}, ${lit(BETA)}, ${lit(GAMMA)}, ${lit(`E2E Stale ${tag}`)})`;
  const testTasks = `select t.id from public.tasks t join public.projects p on p.id = t.project_id join public.clients c on c.id = p.client_id where c.source_lead_id in (${testLeads})`;
  sql(`delete from public.task_events where task_id in (${testTasks});
       delete from public.task_links where task_id in (${testTasks});
       delete from public.tasks where id in (${testTasks});
       delete from public.projects where client_id in (select id from public.clients where source_lead_id in (${testLeads}));`);
  sql(`delete from public.client_private where client_id in (select id from public.clients where source_lead_id in (${testLeads}));
       delete from public.clients where source_lead_id in (${testLeads});`);
  const removed = sql(`with d as (delete from public.leads where id in (${testLeads}) returning 1) select count(*) from d`);
  console.log(`# cleanup: removed ${removed} test lead(s) with their follow-ups and history`);
  console.log(`1..${count}`);
  if (failed) {
    console.log(`# failed ${failed}`);
    process.exitCode = 1;
  }
}
