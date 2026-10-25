// HouseMedia CRM — delivery workflow API tests through the REAL local PostgREST / GoTrue (design 08 rev. 4, §9).
//
//   npm run test:e2e:delivery-api
//
// Uses e2e test accounts only (e2e/lib/local-accounts.mjs). Fixture leads and clients are tagged per run and removed
// at the end through a trusted local session (the API cannot delete them, by design). Prints no secrets.

import { randomUUID } from "node:crypto";
import { ensureTestAccount, lit, localSql, localStatus, signedInClient } from "./lib/local-accounts.mjs";
import { createClient } from "@supabase/supabase-js";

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

const createdLeads = [];
const createdProjects = [];
function wonLead(admin, label, { won = true, confirmed = true } = {}) {
  const id = localSql(`
    insert into public.leads (company_name, contact_name, email, phone, city, country_code, website, owner_id, created_by, sourced_by)
    values (${lit(`E2E ${label} ${tag}`)}, 'Khalid', ${lit(`khalid-${label}-${tag}@example.com`)}, '+966 50 000 0000', 'Riyadh', 'SA',
            'alpha.example', ${lit(admin.id)}, ${lit(admin.id)}, ${lit(admin.id)})
    returning id;`).split("\n")[0];
  if (won) localSql(`update public.leads set stage = 'won'${confirmed ? ", contract_confirmed_at = now()" : ""} where id = ${lit(id)};`);
  createdLeads.push(id);
  return id;
}
const clientRow = (leadId) =>
  localSql(`select c.name || '|' || coalesce(c.city,'') || '|' || coalesce(c.country_code,'') || '|' || coalesce(c.website,'') || '|' ||
                   coalesce(p.contact_name,'') || '|' || coalesce(p.email,'') || '|' || coalesce(p.phone,'') || '|' ||
                   (select count(*) from public.lead_activities a where a.lead_id = c.source_lead_id and a.kind = 'converted_to_client')
            from public.clients c join public.client_private p on p.client_id = c.id where c.source_lead_id = ${lit(leadId)}`);

try {
  const adminAccount = await ensureTestAccount(status, "e2e-admin@example.com", ["admin"]);
  const memberAccount = await ensureTestAccount(status, "e2e-designer@example.com");
  const strategistAccount = await ensureTestAccount(status, "e2e-strategist@example.com", ["strategist"]);
  const admin = await signedInClient(status, adminAccount);
  const member = await signedInClient(status, memberAccount);
  const strategist = await signedInClient(status, strategistAccount);
  const anon = createClient(status.API_URL, status.PUBLISHABLE_KEY ?? status.ANON_KEY, { auth: { persistSession: false } });

  // ---- D-1: conversion through the real API ------------------------------------------------------------
  const rpcLead = wonLead(adminAccount, "rpc");
  const first = await admin.rpc("convert_lead_to_client", { lead: rpcLead });
  check(!first.error && first.data?.[0]?.created === true, "D1.1 the RPC converts an eligible lead", first.error?.message ?? first.data);
  const again = await admin.rpc("convert_lead_to_client", { lead: rpcLead });
  check(!again.error && again.data?.[0]?.created === false && again.data[0].client_id === first.data?.[0]?.client_id,
    "D1.2 a repeated RPC returns the same client with created = false", again.error?.message ?? again.data);
  const expected = `E2E rpc ${tag}|Riyadh|SA|alpha.example|Khalid|khalid-rpc-${tag}@example.com|+966 50 000 0000|1`;
  check(clientRow(rpcLead) === expected, "D1.3 public and private fields copied; one activity", clientRow(rpcLead));

  const directLead = wonLead(adminAccount, "direct");
  const direct = await admin.from("clients").insert({ source_lead_id: directLead }).select("id");
  check(!direct.error && direct.data?.length === 1, "D1.4 a direct API insert linked to an eligible lead succeeds", direct.error?.message);
  check(clientRow(directLead) === expected.replaceAll(`rpc ${tag}`, `direct ${tag}`).replace(`khalid-rpc-`, `khalid-direct-`),
    "D1.5 the direct insert stores the same data and one activity", clientRow(directLead));

  const openLead = wonLead(adminAccount, "open", { won: false });
  const unconfirmed = wonLead(adminAccount, "unconfirmed", { confirmed: false });
  for (const [label, lead] of [["not won", openLead], ["without a confirmed contract", unconfirmed]]) {
    const viaRpc = await admin.rpc("convert_lead_to_client", { lead });
    const viaInsert = await admin.from("clients").insert({ source_lead_id: lead });
    check(viaRpc.error?.code === "23514" && viaInsert.error?.code === "23514",
      `D1.6 a lead ${label} is refused by the RPC and by a direct insert`, [viaRpc.error?.message, viaInsert.error?.message]);
  }
  const conflictLead = wonLead(adminAccount, "conflict");
  const conflict = await admin.from("clients").insert({ source_lead_id: conflictLead, name: "Something else" });
  check(conflict.error?.code === "23514" && conflict.error.message.includes("takes its details from the lead"),
    "D1.7 conflicting copied data is refused", conflict.error?.message);
  const duplicate = await admin.from("clients").insert({ source_lead_id: rpcLead });
  check(duplicate.error?.code === "23505", "D1.8 a direct insert for a converted lead is a unique violation", duplicate.error?.message);
  check(localSql(`select count(*) from public.clients where source_lead_id in (${[openLead, unconfirmed, conflictLead].map(lit).join(",")})`) === "0",
    "D1.9 refused attempts left no client");

  // ---- D-1: client_private through the real API -------------------------------------------------------
  const clientId = first.data?.[0]?.client_id;
  const managerEmbed = await admin.from("clients").select("id, client_private(email)").eq("id", clientId).single();
  check(managerEmbed.data?.client_private?.email === `khalid-rpc-${tag}@example.com`,
    "D1.10 a manager reads contact data, also through the embedded relation", managerEmbed.error?.message ?? managerEmbed.data);
  const memberClients = await member.from("clients").select("*");
  const memberPrivate = await member.from("client_private").select("*");
  const memberEmbed = await member.from("clients").select("*, client_private(*)");
  check(!memberClients.error && memberClients.data.length === 0, "D1.11 a member without tasks sees no clients", memberClients.data);
  check(!memberPrivate.error && memberPrivate.data.length === 0, "D1.12 a member reads no private rows", memberPrivate.data);
  check(!memberEmbed.error && memberEmbed.data.length === 0, "D1.13 the embedded relation returns nothing to a member", memberEmbed.data);
  const memberUpdate = await member.from("client_private").update({ notes: "x" }).eq("client_id", clientId).select("client_id");
  check(!memberUpdate.error && memberUpdate.data.length === 0, "D1.14 a member's update of private data changes nothing", memberUpdate);
  const memberInsert = await member.from("client_private").insert({ client_id: clientId });
  check(memberInsert.error?.code === "42501", "D1.15 a member cannot insert private rows", memberInsert.error?.message);
  const memberConvert = await member.rpc("convert_lead_to_client", { lead: conflictLead });
  const strategistConvert = await strategist.rpc("convert_lead_to_client", { lead: conflictLead });
  check(memberConvert.error?.code === "42501" && strategistConvert.error?.code === "42501",
    "D1.16 members and strategists cannot convert leads", [memberConvert.error?.message, strategistConvert.error?.message]);
  const anonConvert = await anon.rpc("convert_lead_to_client", { lead: conflictLead });
  const anonClients = await anon.from("clients").select("id");
  check(Boolean(anonConvert.error) && Boolean(anonClients.error), "D1.17 anonymous requests are refused",
    [anonConvert.error?.message, anonClients.error?.message]);
  const unlink = await admin.from("clients").update({ source_lead_id: null }).eq("id", clientId);
  check(unlink.error?.code === "42501", "D1.18 the lead link cannot be changed through the API", unlink.error?.message);

  // ---- D-2: projects and tasks through the real API -----------------------------------------------------
  const project = await admin.from("projects").insert({ client_id: clientId, name: `E2E Project ${tag}`, brief: "Launch brief" }).select("id").single();
  check(!project.error, "D2.1 a manager creates a project", project.error?.message);
  createdProjects.push(project.data?.id);
  const task = await admin.from("tasks")
    .insert({ project_id: project.data?.id, title: `E2E Task ${tag}`, kind: "design", assigned_to: memberAccount.id, due_date: "2030-02-20" })
    .select("id, status").single();
  check(!task.error && task.data?.status === "todo", "D2.2 a manager assigns a task to the designer", task.error?.message);
  const taskId = task.data?.id;

  const seenClients = await member.from("clients").select("id, name, client_private(email, phone, contact_name, notes)");
  check(!seenClients.error && seenClients.data.length === 1 && seenClients.data[0].id === clientId,
    "D2.3 the designer now sees the client of their task", seenClients.error?.message ?? seenClients.data);
  const embedded = seenClients.data?.[0]?.client_private;
  check(embedded === null || (Array.isArray(embedded) && embedded.length === 0),
    "D2.4 the embedded private relation returns no contact data to the designer", embedded);
  const seenPrivate = await member.from("client_private").select("*");
  check(!seenPrivate.error && seenPrivate.data.length === 0, "D2.5 a direct read of client_private returns nothing", seenPrivate.data);
  const seenProject = await member.from("projects").select("brief").eq("id", project.data?.id).single();
  check(seenProject.data?.brief === "Launch brief", "D2.6 the designer reads the project brief", seenProject.error?.message);
  const strategistTasks = await strategist.from("tasks").select("id");
  check(!strategistTasks.error && strategistTasks.data.length === 0, "D2.7 a strategist without tasks sees no tasks", strategistTasks.data);

  const patchStatus = await member.from("tasks").update({ status: "in_progress" }).eq("id", taskId).select("id");
  check(patchStatus.error?.code === "42501", "D2.8 the owner cannot PATCH the status directly", patchStatus.error?.message);
  const patchDue = await member.from("tasks").update({ due_date: "2031-01-01" }).eq("id", taskId).select("id");
  check(patchDue.error?.code === "42501", "D2.9 the owner cannot change the due date", patchDue.error?.message);
  const managerPatch = await admin.from("tasks").update({ status: "approved" }).eq("id", taskId).select("id");
  check(managerPatch.error?.code === "42501", "D2.10 a manager cannot PATCH the status directly either", managerPatch.error?.message);
  const started = await member.rpc("start_task", { task: taskId });
  const submitted = await member.rpc("submit_task", { task: taskId, note: "Ready" });
  check(!started.error && !submitted.error, "D2.11 the owner starts and submits through the task actions", [started.error?.message, submitted.error?.message]);
  check(localSql(`select string_agg(details ->> 'to', ',' order by id) from public.task_events where task_id = ${lit(taskId)} and kind = 'status_changed'`) === "in_progress,internal_review",
    "D2.12 each action is recorded once, in order");
  const strangerStart = await strategist.rpc("start_task", { task: taskId });
  check(strangerStart.error?.code === "P0002", "D2.13 someone without access cannot act on the task", strangerStart.error?.message);
  const comment = await member.from("task_events").insert({ task_id: taskId, kind: "comment", body: "Question" });
  const fakeEvent = await member.from("task_events").insert({ task_id: taskId, kind: "client_approved", body: "fake" });
  check(!comment.error && Boolean(fakeEvent.error), "D2.14 the owner may comment but cannot write system events", fakeEvent.error?.message);
  const editEvent = await admin.from("task_events").update({ body: "edited" }).eq("task_id", taskId);
  check(Boolean(editEvent.error), "D2.15 history cannot be edited through the API", editEvent.error?.message);

  // ---- D-3: review, approval and delivery through the real API ----------------------------------------
  const state = () => localSql(`select status || '|' || coalesce(changes_source::text, '-') || '|' || coalesce(delivery_url, '-') || '|' ||
    (select count(*) from public.task_events e where e.task_id = t.id) from public.tasks t where id = ${lit(taskId)}`);
  const ownerReview = await member.rpc("review_task", { task: taskId, decision: "approve_without_client" });
  check(ownerReview.error?.code === "42501", "D3.1 the owner cannot approve their own work", ownerReview.error?.message);
  const changes = await admin.rpc("review_task", { task: taskId, decision: "request_changes", note: "Bigger logo" });
  check(!changes.error && state().startsWith("changes_requested|internal|"), "D3.2 the manager requests internal changes", changes.error?.message ?? state());
  await member.rpc("start_task", { task: taskId });
  await member.rpc("submit_task", { task: taskId });
  await admin.rpc("review_task", { task: taskId, decision: "send_to_client" });
  const noNote = await admin.rpc("record_client_decision", { task: taskId, decision: "approved", note: "" });
  check(noNote.error?.code === "23514", "D3.3 a client decision needs a note", noNote.error?.message);
  const approved = await admin.rpc("record_client_decision", { task: taskId, decision: "approved", note: "Approved by phone" });
  check(!approved.error && state().startsWith("approved|-|-|"), "D3.4 the manager records the client's approval", approved.error?.message ?? state());

  const before = state();
  const badUrl = await member.rpc("deliver_task", { task: taskId, url: "javascript:alert(1)" });
  check(badUrl.error?.code === "23514" && state() === before, "D3.5 an invalid final link is refused and nothing changes", badUrl.error?.message);
  const strangerDeliver = await strategist.rpc("deliver_task", { task: taskId, url: "https://drive.example/x" });
  check(strangerDeliver.error?.code === "P0002" && state() === before, "D3.6 someone else cannot deliver", strangerDeliver.error?.message);
  const delivered = await member.rpc("deliver_task", { task: taskId, url: "https://drive.example/final" });
  check(!delivered.error && state().startsWith("delivered|-|https://drive.example/final|"), "D3.7 the owner delivers with a valid final link", delivered.error?.message ?? state());

  const afterDelivery = state();
  const patchUrl = await member.from("tasks").update({ delivery_url: "https://evil.example" }).eq("id", taskId).select("id");
  const managerPatchUrl = await admin.from("tasks").update({ delivery_url: "https://evil.example" }).eq("id", taskId).select("id");
  check(patchUrl.error?.code === "42501" && managerPatchUrl.error?.code === "42501" && state() === afterDelivery,
    "D3.8 a direct PATCH of the final link is refused for owner and manager; link and history unchanged", [patchUrl.error?.message, state()]);
  const noReason = await member.rpc("set_delivery_link", { task: taskId, url: "https://drive.example/final-2", reason: "" });
  check(noReason.error?.code === "23514" && state() === afterDelivery, "D3.9 a correction without a reason is refused", noReason.error?.message);
  const corrected = await member.rpc("set_delivery_link", { task: taskId, url: "https://drive.example/final-2", reason: "Wrong file" });
  check(!corrected.error && localSql(`select details ->> 'from_url' || ' > ' || (details ->> 'to_url') || ' | ' || body from public.task_events
    where task_id = ${lit(taskId)} and kind = 'delivery_link_changed'`) === "https://drive.example/final > https://drive.example/final-2 | Wrong file",
    "D3.10 a correction records old link, new link and reason", corrected.error?.message);

  const ownerReopen = await member.rpc("reopen_task", { task: taskId, source: "client", reason: "Typo" });
  check(ownerReopen.error?.code === "42501", "D3.11 the owner cannot reopen", ownerReopen.error?.message);
  const reopened = await admin.rpc("reopen_task", { task: taskId, source: "client", reason: "Typo found after publishing" });
  check(!reopened.error && state().startsWith("changes_requested|client|https://drive.example/final-2|"), "D3.12 the manager reopens (client); previous link kept", reopened.error?.message ?? state());
  check(localSql(`select count(*) from public.task_events where task_id = ${lit(taskId)} and kind in ('client_approved', 'delivered', 'delivery_link_changed')`) === "3",
    "D3.13 earlier approval, delivery and correction history is preserved");
  const blocked = await member.rpc("set_task_blocked", { task: taskId, reason: "Waiting for new photos" });
  const unblocked = await member.rpc("set_task_blocked", { task: taskId, reason: "" });
  check(!blocked.error && !unblocked.error && localSql(`select string_agg(kind::text, ',' order by id) from public.task_events where task_id = ${lit(taskId)} and kind in ('blocked','unblocked')`) === "blocked,unblocked",
    "D3.14 the owner sets and clears a blocker, both recorded", [blocked.error?.message, unblocked.error?.message]);
  const cancelByOwner = await member.rpc("cancel_task", { task: taskId, reason: "x" });
  const cancelled = await admin.rpc("cancel_task", { task: taskId, reason: "Client cancelled the campaign" });
  check(cancelByOwner.error?.code === "42501" && !cancelled.error && state().startsWith("cancelled|"), "D3.15 only the manager cancels, with a reason",
    [cancelByOwner.error?.message, cancelled.error?.message]);
} catch (error) {
  failed += 1;
  console.log(`not ok - harness error: ${error.message}`);
} finally {
  // Clients and leads are not deletable through the API; this run's fixtures are removed by a trusted local session.
  if (createdLeads.length) {
    const ids = createdLeads.map(lit).join(",");
    const tasks = `select t.id from public.tasks t join public.projects p on p.id = t.project_id join public.clients c on c.id = p.client_id where c.source_lead_id in (${ids})`;
    localSql(`
      delete from public.task_events where task_id in (${tasks});
      delete from public.task_links where task_id in (${tasks});
      delete from public.tasks where id in (${tasks});
      delete from public.projects where client_id in (select id from public.clients where source_lead_id in (${ids}));
      delete from public.client_private where client_id in (select id from public.clients where source_lead_id in (${ids}));
      delete from public.clients where source_lead_id in (${ids});
      delete from public.leads where id in (${ids});`);
    console.log(`# cleanup: removed ${createdLeads.length} fixture lead(s) and their clients`);
  }
  console.log(`1..${count}`);
  if (failed) {
    console.log(`# failed ${failed}`);
    process.exitCode = 1;
  }
}
