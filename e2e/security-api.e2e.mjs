// HouseMedia CRM — adversarial access checks through the REAL local PostgREST / GoTrue.
//
//   npm run test:e2e:security
//
// Signs in as e2e test accounts only (e2e/lib/local-accounts.mjs) and tries what a curious or malicious member, an
// anonymous caller and a deactivated account could send straight to the API, bypassing the app: privilege
// escalation, private client data (directly and through embedded relations), guessed IDs of other people's tasks,
// forged identity columns and workflow changes outside the task actions. Every attempt must fail or return nothing,
// and the stored data must be unchanged. Fixtures are tagged per run and removed at the end through a trusted local
// session. Prints no secrets.

import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { ensureTestAccount, lit, localSql as sql, localStatus, signedInClient } from "./lib/local-accounts.mjs";

const status = localStatus();
const tag = randomUUID().slice(0, 8);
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
/** A request that was refused, or that returned / changed nothing. */
const nothing = (res) => Boolean(res.error) || (Array.isArray(res.data) ? res.data.length === 0 : res.data == null);

const TABLES = ["account_invitations", "client_private", "clients", "follow_ups", "lead_activities", "lead_collaborators",
  "lead_stage_history", "leads", "profiles", "projects", "task_events", "task_links", "tasks", "user_roles"];
const PRIVATE_EMAIL = `private-${tag}@example.com`;
let leadId = null;

try {
  const adminAccount = await ensureTestAccount(status, "e2e-admin@example.com", ["admin"]);
  const designerAccount = await ensureTestAccount(status, "e2e-designer@example.com");
  const editorAccount = await ensureTestAccount(status, "e2e-editor@example.com");
  const formerAccount = await ensureTestAccount(status, "e2e-former@example.com");
  const admin = await signedInClient(status, adminAccount);
  const designer = await signedInClient(status, designerAccount);
  const editor = await signedInClient(status, editorAccount);
  const former = await signedInClient(status, formerAccount);
  const anon = createClient(status.API_URL, status.PUBLISHABLE_KEY ?? status.ANON_KEY, { auth: { persistSession: false } });

  // ---- Fixture: a converted client with private contact data, one project, a task for each member ------------
  leadId = sql(`
    insert into public.leads (company_name, contact_name, email, phone, city, country_code, owner_id, created_by, sourced_by)
    values (${lit(`E2E Sec ${tag}`)}, 'Private Person', ${lit(PRIVATE_EMAIL)}, '+966 55 123 4567', 'Jeddah', 'SA',
            ${lit(adminAccount.id)}, ${lit(adminAccount.id)}, ${lit(adminAccount.id)})
    returning id;`).split("\n")[0];
  sql(`update public.leads set stage = 'won', contract_confirmed_at = now() where id = ${lit(leadId)};`);
  const converted = await admin.rpc("convert_lead_to_client", { lead: leadId });
  const clientId = converted.data?.[0]?.client_id;
  await admin.from("client_private").update({ notes: `internal note ${tag}` }).eq("client_id", clientId);
  const project = await admin.from("projects").insert({ client_id: clientId, name: `Sec project ${tag}` }).select("id").single();
  const newTask = async (title, assignee) =>
    (await admin.from("tasks").insert({ project_id: project.data.id, title, kind: "video", assigned_to: assignee, brief: `brief of ${title}` }).select("id").single()).data?.id;
  const designerTask = await newTask(`Designer task ${tag}`, designerAccount.id);
  const editorTask = await newTask(`Editor task ${tag}`, editorAccount.id);
  const formerTask = await newTask(`Former task ${tag}`, formerAccount.id);
  await admin.from("task_links").insert({ task_id: editorTask, kind: "draft", url: "https://drive.example/editor-draft" });
  if (!clientId || !designerTask || !editorTask || !formerTask) throw new Error("fixture setup failed");
  const taskState = (id) => sql(`select status || '|' || assigned_to || '|' || coalesce(delivery_url, '-') || '|' || coalesce(blocked_reason, '-') || '|' ||
    (select count(*) from public.task_events e where e.task_id = t.id) from public.tasks t where id = ${lit(id)}`);

  // ---- Anonymous callers -----------------------------------------------------------------------------------
  const anonReads = await Promise.all(TABLES.map((t) => anon.from(t).select("*").limit(1)));
  check(anonReads.every(nothing), "S1 anonymous requests read nothing from any table",
    anonReads.map((r, i) => `${TABLES[i]}:${r.error?.code ?? r.data?.length}`));
  const anonRpc = await Promise.all([
    anon.rpc("start_task", { task: designerTask }), anon.rpc("convert_lead_to_client", { lead: leadId }),
    anon.rpc("lead_stage_counts"), anon.rpc("deliver_task", { task: designerTask, url: "https://x.example" }),
  ]);
  check(anonRpc.every((r) => r.error), "S2 anonymous requests cannot call the RPCs", anonRpc.map((r) => r.error?.code ?? "allowed"));
  const anonWrite = await anon.from("user_roles").insert({ user_id: designerAccount.id, role: "admin" });
  check(Boolean(anonWrite.error), "S3 anonymous requests cannot write", anonWrite.error?.code);

  // ---- Privilege escalation by a member ------------------------------------------------------------------------
  const rolesBefore = sql(`select string_agg(role::text, ',' order by role) from public.user_roles where user_id = ${lit(designerAccount.id)}`);
  const grantSelf = await designer.from("user_roles").insert({ user_id: designerAccount.id, role: "admin" });
  const changeRole = await designer.from("user_roles").update({ role: "admin" }).eq("user_id", designerAccount.id).select();
  check(Boolean(grantSelf.error) && nothing(changeRole) && sql(`select string_agg(role::text, ',' order by role) from public.user_roles where user_id = ${lit(designerAccount.id)}`) === rolesBefore,
    "S4 a member cannot grant themselves admin (insert or update of their roles)", [grantSelf.error?.code, changeRole.error?.code]);
  const grantOther = await designer.from("user_roles").insert({ user_id: editorAccount.id, role: "admin" });
  check(Boolean(grantOther.error), "S5 a member cannot grant roles to someone else", grantOther.error?.code);
  const reactivate = await designer.from("profiles").update({ status: "deactivated" }).eq("id", editorAccount.id).select();
  check(nothing(reactivate) && sql(`select status from public.profiles where id = ${lit(editorAccount.id)}`) === "active",
    "S6 a member cannot change another account's status", reactivate.error?.code);
  const invite = await designer.from("account_invitations").insert({ email: `x-${tag}@example.com`, role: "admin" });
  check(Boolean(invite.error), "S7 a member cannot create invitations", invite.error?.code);

  // ---- Private client data ---------------------------------------------------------------------------------------
  const privateDirect = await designer.from("client_private").select("*");
  check(!privateDirect.error && privateDirect.data.length === 0, "S8 a member reads no client_private rows", privateDirect.data?.length);
  const embeds = await Promise.all([
    designer.from("clients").select("*, client_private(*)").eq("id", clientId),
    designer.from("projects").select("*, client:clients(*, client_private(*))").eq("id", project.data.id),
    designer.from("tasks").select("*, project:projects(*, client:clients(*, client_private(*)))").eq("id", designerTask),
  ]);
  const leaked = JSON.stringify(embeds.map((r) => r.data));
  check(embeds.every((r) => !r.error) && !leaked.includes(PRIVATE_EMAIL) && !leaked.includes("+966 55 123 4567") && !leaked.includes("Private Person")
    && !leaked.includes(`internal note ${tag}`) && leaked.includes(clientId),
    "S9 embedded relations (client, project → client, task → project → client) show the client but none of its private data",
    embeds.map((r) => r.error?.message));
  const clientColumns = Object.keys(embeds[0].data?.[0] ?? {}).sort();
  check(!clientColumns.some((c) => /mail|phone|contact|note/.test(c)), "S10 the clients table itself carries no contact or note columns", clientColumns);
  const viaLead = await designer.from("leads").select("*").eq("id", leadId);
  const viaActivity = await designer.from("lead_activities").select("*").eq("lead_id", leadId);
  check(nothing(viaLead) && nothing(viaActivity), "S11 the source lead (with the same contact data) is not readable by the member");
  const search = await designer.from("clients").select("id").or(`name.ilike.*${tag}*,website.ilike.*${tag}*`);
  const filterProbe = await designer.from("client_private").select("client_id").ilike("email", `%${tag}%`);
  check(!filterProbe.error && filterProbe.data.length === 0 && !search.error,
    "S12 filtering on private columns reveals nothing (no existence oracle)", filterProbe.data?.length);
  const privateWrite = await designer.from("client_private").update({ email: "attacker@example.com" }).eq("client_id", clientId).select();
  check(nothing(privateWrite) && sql(`select email from public.client_private where client_id = ${lit(clientId)}`) === PRIVATE_EMAIL,
    "S13 a member cannot overwrite private contact data", privateWrite.error?.code);

  // ---- Other people's work by guessed ID ---------------------------------------------------------------------------
  const otherTask = await designer.from("tasks").select("*").eq("id", editorTask);
  const otherEvents = await designer.from("task_events").select("*").eq("task_id", editorTask);
  const otherLinks = await designer.from("task_links").select("*").eq("task_id", editorTask);
  check(nothing(otherTask) && nothing(otherEvents) && nothing(otherLinks), "S14 a member cannot read another member's task, history or links by ID");
  const projectTasks = await designer.from("tasks").select("id").eq("project_id", project.data.id);
  check(!projectTasks.error && projectTasks.data.length === 1 && projectTasks.data[0].id === designerTask,
    "S15 in a shared project a member sees only their own task", projectTasks.data);
  const before = taskState(editorTask);
  const actions = await Promise.all([
    designer.rpc("start_task", { task: editorTask }),
    designer.rpc("set_task_blocked", { task: editorTask, reason: "sabotage" }),
    designer.rpc("deliver_task", { task: editorTask, url: "https://evil.example" }),
    designer.from("tasks").update({ assigned_to: designerAccount.id }).eq("id", editorTask).select(),
    designer.from("tasks").update({ title: "renamed" }).eq("id", editorTask).select(),
    designer.from("task_events").insert({ task_id: editorTask, kind: "comment", body: "hi" }),
    designer.from("task_links").insert({ task_id: editorTask, kind: "reference", url: "https://evil.example" }),
    designer.from("tasks").delete().eq("id", editorTask).select(),
  ]);
  check(actions.every(nothing) && taskState(editorTask) === before,
    "S16 a member cannot act on, reassign, rename, comment on, link to or delete another member's task; nothing changed",
    actions.map((r) => r.error?.code ?? r.data?.length ?? "ok"));

  // ---- Their own task: only through the workflow actions ---------------------------------------------------------
  const own = taskState(designerTask);
  const ownDirect = await Promise.all([
    designer.from("tasks").update({ status: "delivered" }).eq("id", designerTask).select(),
    designer.from("tasks").update({ delivery_url: "https://drive.example/x" }).eq("id", designerTask).select(),
    designer.from("tasks").update({ assigned_to: editorAccount.id }).eq("id", designerTask).select(),
    designer.from("tasks").update({ approved_at: new Date().toISOString() }).eq("id", designerTask).select(),
  ]);
  check(ownDirect.every(nothing) && taskState(designerTask) === own,
    "S17 on their own task a member cannot set status, final link, assignee or approval stamps directly", ownDirect.map((r) => r.error?.code));
  const forged = await designer.from("task_events").insert({ task_id: designerTask, kind: "comment", body: `forged ${tag}`, actor_id: adminAccount.id });
  const storedActor = sql(`select coalesce(string_agg(actor_id::text, ','), '-') from public.task_events where task_id = ${lit(designerTask)} and body = ${lit(`forged ${tag}`)}`);
  check(Boolean(forged.error) || storedActor === designerAccount.id, "S18 a comment cannot be attributed to someone else", forged.error?.code ?? storedActor);
  const forgedKind = await designer.from("task_events").insert({ task_id: designerTask, kind: "client_approved", body: "fake approval" });
  check(Boolean(forgedKind.error), "S19 a member cannot write workflow events (e.g. a fake client approval)", forgedKind.error?.code);
  const selfReview = await designer.rpc("review_task", { task: designerTask, decision: "approve_without_client" });
  const selfClient = await designer.rpc("record_client_decision", { task: designerTask, decision: "approved", note: "trust me" });
  check(Boolean(selfReview.error) && Boolean(selfClient.error) && taskState(designerTask) === own,
    "S20 a member cannot approve or record a client decision on their own task", [selfReview.error?.code, selfClient.error?.code]);
  const creates = await Promise.all([
    designer.from("clients").insert({ name: `Sneaky ${tag}` }),
    designer.from("projects").insert({ client_id: clientId, name: `Sneaky ${tag}` }),
    designer.from("tasks").insert({ project_id: project.data.id, title: `Sneaky ${tag}`, kind: "other", assigned_to: designerAccount.id }),
    designer.from("clients").update({ archived_at: new Date().toISOString() }).eq("id", clientId).select(),
    designer.from("projects").update({ status: "cancelled" }).eq("id", project.data.id).select(),
  ]);
  check(creates.every(nothing) && sql(`select count(*) from public.clients where name = ${lit(`Sneaky ${tag}`)}`) === "0",
    "S21 a member cannot create or archive clients, create or close projects, or create tasks", creates.map((r) => r.error?.code));

  // ---- A deactivated account whose access token is still valid -----------------------------------------------------
  sql(`update public.profiles set status = 'deactivated' where id = ${lit(formerAccount.id)};`);
  const formerReads = await Promise.all(["tasks", "projects", "clients", "task_events", "client_private"].map((t) => former.from(t).select("id").limit(5)));
  check(formerReads.every(nothing), "S22 a deactivated account with a still-valid token reads no work data",
    formerReads.map((r) => r.error?.code ?? r.data?.length));
  const formerBefore = taskState(formerTask);
  const formerAct = await former.rpc("start_task", { task: formerTask });
  const formerComment = await former.from("task_events").insert({ task_id: formerTask, kind: "comment", body: "after deactivation" });
  check(Boolean(formerAct.error) && Boolean(formerComment.error) && taskState(formerTask) === formerBefore,
    "S23 a deactivated account cannot act on or comment on its former task", [formerAct.error?.code, formerComment.error?.code]);
  const editorSees = await editor.from("tasks").select("id").eq("id", editorTask);
  check(!editorSees.error && editorSees.data.length === 1, "S24 control: the rightful owner still reads their task");

  // ---- Error responses do not leak internals ---------------------------------------------------------------------
  const errorText = JSON.stringify([grantSelf.error, privateWrite.error, actions[0].error, ownDirect[0].error]);
  check(!/password|secret|sb_secret|service_role|eyJ/i.test(errorText), "S25 refusals carry no credentials or tokens");
} catch (error) {
  failed += 1;
  console.log(`not ok - harness error: ${error.message.split("\n")[0]}`);
} finally {
  if (leadId) {
    const clients = `select id from public.clients where source_lead_id = ${lit(leadId)}`;
    const tasks = `select t.id from public.tasks t join public.projects p on p.id = t.project_id where p.client_id in (${clients})`;
    sql(`delete from public.task_events where task_id in (${tasks});
         delete from public.task_links where task_id in (${tasks});
         delete from public.tasks where id in (${tasks});
         delete from public.projects where client_id in (${clients});
         delete from public.client_private where client_id in (${clients});
         delete from public.clients where id in (${clients});
         delete from public.lead_activities where lead_id = ${lit(leadId)};
         delete from public.lead_stage_history where lead_id = ${lit(leadId)};
         delete from public.leads where id = ${lit(leadId)};`);
    console.log(`# cleanup: removed fixture lead ${sql(`select count(*) from public.leads where id = ${lit(leadId)}`) === "0" ? "and its client" : "FAILED"}`);
  }
}
console.log(`1..${count}`);
if (failed) {
  console.log(`# failed ${failed}`);
  process.exit(1);
}
