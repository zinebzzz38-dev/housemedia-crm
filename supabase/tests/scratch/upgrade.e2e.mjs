// HouseMedia CRM — upgrade test for the delivery migrations on THROWAWAY Postgres containers.
//
//   npm run test:db:upgrade
//
// A production database already holds users, leads, follow-ups and their history when D-1 … D-3 arrive. This test
// rebuilds that situation and proves the upgrade is safe:
//   1. apply the pre-delivery migrations and seed realistic business data;
//   2. apply each delivery migration inside one transaction (as `supabase db push` does);
//   3. the existing data is byte-for-byte unchanged and nothing was created automatically;
//   4. the upgraded schema (public + private, with grants and policies) is identical to a clean install, which the
//      pgTAP suites (npm run test:db) verify in full;
//   5. conversion and sales work on the pre-existing data;
//   6. the emergency rollback (docs/release/delivery-rollback.sql) returns the schema to its pre-upgrade state, except
//      for the enum value PostgreSQL cannot drop, and still leaves the business data unchanged.
// It never touches Supabase Local's data (only a read-only lookup made by scratch-db.mjs).

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { startScratchDb } from "../lib/scratch-db.mjs";

const LAST_PRE_DELIVERY = "20261019130100_leads_pipeline_follow_ups.sql";
const ROLLBACK = join(import.meta.dirname, "..", "..", "..", "docs", "release", "delivery-rollback.sql");
const EXISTING = ["auth.users", "public.profiles", "public.user_roles", "public.account_invitations", "public.leads",
  "public.lead_collaborators", "public.lead_stage_history", "public.lead_activities", "public.follow_ups"];

let count = 0;
let failed = 0;
function check(condition, description, detail) {
  count += 1;
  if (condition) console.log(`ok ${count} - ${description}`);
  else {
    failed += 1;
    console.log(`not ok ${count} - ${description}`);
    if (detail !== undefined) console.log(`#   got: ${typeof detail === "string" ? detail : JSON.stringify(detail).slice(0, 2000)}`);
  }
}

const schemaDump = (db) =>
  execFileSync("docker", ["exec", db.name, "pg_dump", "-U", "postgres", "-d", "postgres", "--schema-only", "-n", "public", "-n", "private"],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split(/\r?\n/).filter((l) => l && !l.startsWith("--") && !/^\\(un)?restrict /.test(l)).join("\n");
const diffLines = (a, b) => {
  const left = new Set(a.split("\n"));
  const right = new Set(b.split("\n"));
  return { removed: [...left].filter((l) => !right.has(l)), added: [...right].filter((l) => !left.has(l)) };
};

let upgraded = null;
let clean = null;
try {
  upgraded = await startScratchDb({ until: LAST_PRE_DELIVERY });
  const { sql } = upgraded;
  console.log(`# scratch container ${upgraded.name}: applied ${upgraded.migrations} pre-delivery migrations; pending: ${upgraded.pending.join(", ")}`);
  check(upgraded.pending.length === 3 && upgraded.pending.every((f) => f.startsWith("20261025")), "U1 exactly the three delivery migrations are pending", upgraded.pending);

  // ---- 1. Existing business data, as production has it ------------------------------------------------------
  const uid = (email) => `(select id from public.profiles where email = '${email}')`;
  for (const email of ["owner@hm.test", "strategist@hm.test", "designer@hm.test", "former@hm.test", "invitee@hm.test"]) {
    sql(`insert into auth.users (id, aud, role, email, email_confirmed_at) values (gen_random_uuid(), 'authenticated', 'authenticated', '${email}', now())`);
  }
  sql(`select private.bootstrap_first_admin('owner@hm.test');`);
  sql(`update public.profiles set status = 'active' where email in ('strategist@hm.test', 'designer@hm.test', 'former@hm.test');
       insert into public.user_roles (user_id, role) values (${uid("strategist@hm.test")}, 'strategist');
       update public.profiles set status = 'deactivated' where email = 'former@hm.test';`);
  sql(`insert into public.leads (company_name, contact_name, email, phone, city, country_code, website, notes, owner_id, created_by, sourced_by)
       select 'Office ' || i, 'Contact ' || i, 'contact' || i || '@office.test', '+966 50 000 ' || lpad(i::text, 4, '0'),
              (array['Riyadh', 'Jeddah', 'Dammam', 'الرياض'])[1 + i % 4], 'SA', 'office' || i || '.test', 'Note ' || i,
              case when i % 3 = 0 then ${uid("strategist@hm.test")} else ${uid("owner@hm.test")} end,
              ${uid("owner@hm.test")}, ${uid("owner@hm.test")}
       from generate_series(1, 240) i;`);
  sql(`update public.leads set stage = 'contacted' where company_name ~ '^Office [0-9]*[1-3]$';
       update public.leads set stage = 'proposal' where company_name ~ '^Office [0-9]*[45]$';
       update public.leads set stage = 'won' where company_name ~ '^Office [0-9]*[67]$';
       update public.leads set contract_confirmed_at = now(), contract_confirmed_by = ${uid("owner@hm.test")} where company_name ~ '^Office [0-9]*6$';
       update public.leads set stage = 'lost', lost_reason = 'Budget' where company_name ~ '^Office [0-9]*8$';
       update public.leads set archived_at = now(), archived_by = ${uid("owner@hm.test")} where company_name ~ '^Office [0-9]*9$';`);
  sql(`insert into public.follow_ups (lead_id, title, type, due_at, assigned_to, created_by)
       select id, 'Call back', 'call', now() + ((row_number() over (order by id)) % 20 - 10) * interval '1 day', owner_id, ${uid("owner@hm.test")}
       from public.leads where archived_at is null and stage not in ('won', 'lost');
       insert into public.lead_collaborators (lead_id, user_id, added_by)
       select id, ${uid("designer@hm.test")}, ${uid("owner@hm.test")} from public.leads where company_name ~ '^Office [0-9]*1$';`);
  const counts = () => EXISTING.map((t) => `${t}=${sql(`select count(*) from ${t}`)}`).join(" ");
  const fingerprint = () => EXISTING.map((t) => `${t}:${sql(`select md5(coalesce(string_agg(row_to_json(t)::text, E'\\n' order by row_to_json(t)::text), '')) from ${t} t`)}`).join(" ");
  const seeded = counts();
  console.log(`# seeded: ${seeded}`);
  check(Number(sql("select count(*) from public.leads")) === 240 && Number(sql("select count(*) from public.follow_ups")) > 50
    && Number(sql("select count(*) from public.lead_stage_history")) > 240, "U2 realistic pre-delivery data is in place (leads in every state, follow-ups, history)");
  const before = fingerprint();
  const schemaBefore = schemaDump(upgraded);

  // ---- 2. Upgrade --------------------------------------------------------------------------------------------
  let upgradeError = null;
  try {
    upgraded.applyPending({ singleTransaction: true });
  } catch (error) {
    upgradeError = error.message;
  }
  check(upgradeError === null, "U3 each delivery migration applies inside a single transaction on the populated database", upgradeError);

  // ---- 3. Existing data untouched ------------------------------------------------------------------------
  check(fingerprint() === before, "U4 every pre-existing row (users, roles, invitations, leads, history, follow-ups) is byte-for-byte unchanged");
  check(sql("select (select count(*) from public.clients) + (select count(*) from public.projects) + (select count(*) from public.tasks)") === "0",
    "U5 the upgrade creates no clients, projects or tasks by itself");

  // ---- 4. Same schema as a clean install --------------------------------------------------------------------
  clean = await startScratchDb();
  const diff = diffLines(schemaDump(clean), schemaDump(upgraded));
  check(diff.added.length === 0 && diff.removed.length === 0,
    "U6 the upgraded schema, grants and policies are identical to a clean install of all migrations", diff);
  clean.stop();
  clean = null;

  // ---- 5. Working on the existing data ---------------------------------------------------------------------
  const asUser = (email) => `do $$ begin perform set_config('request.jwt.claims',
      (select json_build_object('role', 'authenticated', 'sub', id)::text from public.profiles where email = '${email}'), false); end $$;
    set role authenticated;`;
  const eligible = sql(`select id from public.leads where company_name = 'Office 6'`);
  const notConfirmed = sql(`select id from public.leads where company_name = 'Office 7'`);
  const conversion = sql(`${asUser("owner@hm.test")} select created from public.convert_lead_to_client('${eligible}');`);
  check(conversion.endsWith("t") && sql(`select c.name || '|' || p.email from public.clients c join public.client_private p on p.client_id = c.id where c.source_lead_id = '${eligible}'`)
    === "Office 6|contact6@office.test", "U7 an existing won lead with a confirmed contract converts, with its contact data in client_private", conversion);
  let refused = "";
  try {
    sql(`${asUser("owner@hm.test")} select public.convert_lead_to_client('${notConfirmed}');`);
  } catch (error) {
    refused = String(error.stderr ?? error.message);
  }
  check(refused.includes("confirmed contract"), "U8 an existing won lead without a confirmed contract is refused", refused.slice(0, 300));
  const stageCounts = sql(`${asUser("strategist@hm.test")} select sum(total) from public.lead_stage_counts();`).split("\n").pop();
  check(Number(stageCounts) === Number(sql("select count(*) from public.leads where archived_at is null")), "U9 the sales stage counts still cover every active lead", stageCounts);
  const moved = sql(`${asUser("strategist@hm.test")} select public.change_lead_stage((select id from public.leads where company_name = 'Office 2'), 'interested', 'after upgrade');`);
  check(sql(`select stage from public.leads where company_name = 'Office 2'`) === "interested", "U10 a stage change on an existing lead still works", moved);
  let formerAssign = "";
  try {
    sql(`${asUser("owner@hm.test")} insert into public.projects (client_id, name) values ((select id from public.clients limit 1), 'P');
         insert into public.tasks (project_id, title, kind, assigned_to) values ((select id from public.projects limit 1), 'T', 'design', ${uid("former@hm.test")});`);
  } catch (error) {
    formerAssign = String(error.stderr ?? error.message);
  }
  check(/active/i.test(formerAssign), "U11 a pre-existing deactivated account cannot be given work", formerAssign.slice(0, 300));

  // ---- 6. Emergency rollback rehearsal ---------------------------------------------------------------------
  const afterUse = fingerprint();
  let unconfirmed = "";
  try {
    sql(readFileSync(ROLLBACK, "utf8"));
  } catch (error) {
    unconfirmed = String(error.stderr ?? error.message);
  }
  check(unconfirmed.includes("Refusing to run") && sql("select to_regclass('public.clients') is not null") === "t",
    "U12 the rollback script refuses to run without explicit confirmation and changes nothing");
  sql(`set housemedia.confirm_delivery_rollback = 'yes';\n${readFileSync(ROLLBACK, "utf8")}`);
  const rolledBack = diffLines(schemaBefore, schemaDump(upgraded));
  // pg_dump lists enum values one per line, so appending a value also adds a comma to the line before it.
  const [previous] = rolledBack.removed;
  const onlyEnum = rolledBack.removed.length === 1 && rolledBack.added.length === 2
    && rolledBack.added.includes(`${previous},`) && rolledBack.added.includes("    'converted_to_client'");
  check(onlyEnum, "U13 after the rollback the schema matches the pre-upgrade schema except the enum value PostgreSQL cannot drop", rolledBack);
  check(fingerprint() === afterUse, "U14 the rollback leaves users, leads, follow-ups and their history unchanged");
} catch (error) {
  failed += 1;
  console.log(`not ok - harness error: ${error.message.split("\n").slice(0, 3).join(" | ")}`);
} finally {
  const removed = [upgraded, clean].filter(Boolean).every((db) => db.stop());
  check(removed, "Z the scratch containers were removed");
  console.log(`1..${count}`);
  if (failed) {
    console.log(`# failed ${failed}`);
    process.exitCode = 1;
  }
}
