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
} catch (error) {
  failed += 1;
  console.log(`not ok - harness error: ${error.message}`);
} finally {
  // Clients and leads are not deletable through the API; this run's fixtures are removed by a trusted local session.
  if (createdLeads.length) {
    const ids = createdLeads.map(lit).join(",");
    localSql(`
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
