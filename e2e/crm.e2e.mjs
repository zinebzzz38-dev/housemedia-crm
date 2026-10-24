// HouseMedia CRM — browser end-to-end test against the app running on Supabase LOCAL.
//
//   npm run start:local          (in another terminal: production build on http://localhost:3000)
//   npm run test:e2e:app         (asks for the local admin's password at a hidden prompt)
//
// The test signs in as the local admin owner.local@example.com with the password you give it
// (E2E_OWNER_PASSWORD, or the hidden prompt). It never changes that password. If the local database has no
// admin yet, it performs the documented first-admin bootstrap for that account with the same password.
//
// Drives the installed Microsoft Edge (playwright-core, no browser download). Refuses to run unless the
// Supabase API is local. Keys and passwords are never printed.
//
// Local state this test leaves on purpose (the database forbids deleting them):
//   * the local owner account owner.local@example.com, bootstrapped as first admin on the first run;
//   * one invited member per run (deactivated at the end) and their accepted invitation.
// Leads, follow-ups and activity created by the run are deleted at the end (trusted local session).

import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright-core";
import { askHidden } from "../scripts/lib/hidden-prompt.mjs";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const OWNER = "owner.local@example.com";
const DB = "supabase_db_housemedia-crm";

const status = JSON.parse(
  execFileSync("npx", ["--no-install", "supabase", "status", "-o", "json"], {
    encoding: "utf8",
    shell: process.platform === "win32",
    stdio: ["ignore", "pipe", "ignore"],
  }),
);
if (!["127.0.0.1", "localhost"].includes(new URL(status.API_URL).hostname)) throw new Error("Supabase API is not local");
if (!["127.0.0.1", "localhost"].includes(new URL(BASE).hostname)) throw new Error("App URL is not local");

const sql = (query) =>
  execFileSync("docker", ["exec", "-i", DB, "psql", "-U", "postgres", "-d", "postgres", "-X", "-At", "-q", "-v", "ON_ERROR_STOP=1"], {
    input: query,
    encoding: "utf8",
  }).trim();
const lit = (v) => `'${String(v).replaceAll("'", "''")}'`;

const authAdmin = createClient(status.API_URL, status.SECRET_KEY ?? status.SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
}).auth.admin;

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

async function mailLink(email) {
  const mail = status.MAILPIT_URL ?? status.INBUCKET_URL;
  for (let i = 0; i < 40; i += 1) {
    const res = await fetch(`${mail}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
    const list = await res.json();
    const message = list.messages?.[0];
    if (message) {
      const full = await (await fetch(`${mail}/api/v1/message/${message.ID}`)).json();
      const href = full.HTML.match(/href="([^"]*token_hash=[^"]*)"/)?.[1];
      if (href) return href.replaceAll("&amp;", "&");
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`no invitation email for ${email}`);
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

// The local admin's own password: provided, never generated or changed by this test.
const ownerPassword = process.env.E2E_OWNER_PASSWORD
  ?? (process.stdin.isTTY ? await askHidden(`Password of the local admin ${OWNER}: `) : "");
if (!ownerPassword) {
  console.error(`Set E2E_OWNER_PASSWORD (or run in an interactive terminal) to the password of ${OWNER}.`);
  process.exit(1);
}
if (sql("select count(*) from private.bootstrap_state") === "1") {
  const probe = createClient(status.API_URL, status.PUBLISHABLE_KEY ?? status.ANON_KEY, { auth: { persistSession: false } });
  const { error } = await probe.auth.signInWithPassword({ email: OWNER, password: ownerPassword });
  if (error) {
    console.error(`That is not the current password of ${OWNER} on Supabase Local. Nothing was run.`);
    console.error("Set a new one with: npm run local:set-password");
    process.exit(1);
  }
  await probe.auth.signOut();
}

const browser = await chromium.launch({ channel: "msedge", headless: true });
const memberPassword = newPassword();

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
  await anon.fill("#email", OWNER);
  await anon.fill("#password", "Wrong-password-123");
  await anon.click("button[type=submit]");
  await anon.getByText("The email or password is incorrect.").waitFor({ timeout: 10000 });
  check(true, "U3 a wrong password shows a clear error");

  // ---- First admin: documented bootstrap procedure (local only) -------------------------------------
  const bootstrapped = sql("select count(*) from private.bootstrap_state") === "1";
  const pendingOwnerId = sql(`select id from public.profiles where email = ${lit(OWNER)} and status = 'pending'`);
  if (!bootstrapped && pendingOwnerId) {
    // The owner accepted earlier but the bootstrap was not run yet: same procedure from step 3, signing in
    // with the password provided (set it first with `npm run local:set-password` if needed).
    await signIn(admin, OWNER, ownerPassword);
    // The server streams the redirect for non-active accounts, so wait for it.
    await admin.waitForURL(/\/en\/account$/, { timeout: 15000 }).catch(() => {});
    check(new URL(admin.url()).pathname === "/en/account", "B1 a confirmed account without an admin invitation stays pending", admin.url());
    sql(`select private.bootstrap_first_admin(${lit(OWNER)})`);
    await admin.goto(`${BASE}/en`);
    check(new URL(admin.url()).pathname === "/en", "B2 after the bootstrap the owner reaches the dashboard", admin.url());
  } else if (!bootstrapped) {
    // 1. Invite the owner through the Auth admin API (what Studio's "Invite user" does).
    const { error } = await authAdmin.inviteUserByEmail(OWNER, { redirectTo: `${BASE}/en/auth/confirm` });
    if (error) throw new Error(`owner invite failed: ${error.code ?? error.status}`);
    // 2. The owner accepts and sets a password: no invitation row exists, so the account stays pending.
    await acceptInvitation(admin, OWNER, ownerPassword);
    await admin.waitForURL(/\/en\/account$/, { timeout: 15000 }).catch(() => {});
    check(new URL(admin.url()).pathname === "/en/account", "B1 an accepted Auth invite without an admin invitation stays pending", admin.url());
    // 3. Trusted SQL session (database owner): the one-time bootstrap.
    sql(`select private.bootstrap_first_admin(${lit(OWNER)})`);
    await admin.goto(`${BASE}/en`);
    check(new URL(admin.url()).pathname === "/en", "B2 after the bootstrap the owner reaches the dashboard", admin.url());
  } else {
    const ownerId = sql(`select id from public.profiles where email = ${lit(OWNER)}`);
    if (!ownerId) throw new Error(`bootstrap was done for another account; this test expects ${OWNER}`);
    await signIn(admin, OWNER, ownerPassword);
    check(new URL(admin.url()).pathname === "/en", "B2 the owner signs in and reaches the dashboard", admin.url());
  }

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
    === `${memberId}|${sql(`select id from public.profiles where email = ${lit(OWNER)}`)}|${sql(`select id from public.profiles where email = ${lit(OWNER)}`)}`,
    "L2 an admin assigns a lead to a member; created_by and sourced_by stay the admin");

  await admin.goto(`${alphaUrl}/edit`);
  await admin.fill("#city", "Dammam");
  await Promise.all([admin.waitForURL(/notice=saved/, { timeout: 15000 }), admin.getByRole("button", { name: "Save changes" }).click()]);
  await admin.goto(alphaUrl);
  check((await admin.locator("main").innerText()).includes("Dammam"), "L3 an edit persists after refresh");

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
  check((await admin.locator("main").innerText()).includes("New → Contacted"), "P3 the stage history is shown on the lead");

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
  const r2 = await memberApi.from("follow_ups").update({ assigned_to: sql(`select id from public.profiles where email = ${lit(OWNER)}`) }).eq("title", `Send proposal ${tag}`).select("id");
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

  // ---- Last admin and deactivation -------------------------------------------------------------------
  await admin.goto(`${BASE}/en/settings/team`);
  const ownRow = admin.locator("li", { hasText: OWNER });
  await ownRow.getByRole("button", { name: "Deactivate" }).click();
  await admin.locator("dialog[open]").getByRole("button", { name: "Deactivate" }).click();
  await admin.getByText("There must always be at least one active administrator.").waitFor({ timeout: 15000 });
  check(true, "A1 the last admin cannot deactivate themselves (database refusal shown in the UI)");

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
  const removed = sql(`with d as (delete from public.leads where company_name in (${lit(ALPHA)}, ${lit(BETA)}, ${lit(`E2E Stale ${tag}`)}) returning 1) select count(*) from d`);
  console.log(`# cleanup: removed ${removed} test lead(s) with their follow-ups and history`);
  console.log(`1..${count}`);
  if (failed) {
    console.log(`# failed ${failed}`);
    process.exitCode = 1;
  }
}
