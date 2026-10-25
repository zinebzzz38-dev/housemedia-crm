// HouseMedia CRM — multi-transaction and multi-session tests on a THROWAWAY Postgres container.
//
//   node supabase/tests/scratch/multi-session.e2e.mjs
//
// Some rules can only be tested with committed data in separate transactions (invitation expiry, concurrent
// admin changes). Committed admins, invitations and the bootstrap record are permanent by design, so these
// tests never touch the Supabase Local database. Instead they start a new container from the same Postgres
// image with no network (--network none), apply every migration in supabase/migrations, run, and remove
// the container in `finally`.
//
// The scratch database has no Auth server: auth.users rows are inserted directly, and the two columns that
// GoTrue's own migrations add (email_confirmed_at, is_anonymous) are added first.

import { startScratchDb } from "../lib/scratch-db.mjs";

function trySql(query) {
  try {
    return { ok: true, out: sql(query) };
  } catch (error) {
    return { ok: false, err: String(error.stderr ?? error.message) };
  }
}

let sql;
let session;
let stopScratch = () => true;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(condition, what, timeoutMs = 20000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (sql(`select (${condition})::text`) === "true") return true;
    await pause(100);
  }
  throw new Error(`timed out waiting for ${what}`);
}

// True once session `app` is blocked on a lock.
const blockedOnLock = (app) =>
  `exists (select 1 from pg_stat_activity where application_name = '${app}' and wait_event_type = 'Lock')`;
// True once session `app` has reached its pg_sleep (it holds whatever it locked before).
const sleeping = (app) =>
  `exists (select 1 from pg_stat_activity where application_name = '${app}' and query ilike '%pg_sleep%' and state = 'active')`;

let count = 0;
let failed = 0;
function check(condition, description, detail) {
  count += 1;
  if (condition) {
    console.log(`ok ${count} - ${description}`);
  } else {
    failed += 1;
    console.log(`not ok ${count} - ${description}`);
    if (detail !== undefined) console.log(`#   got: ${JSON.stringify(detail)}`);
  }
}

const uid = (email) => `(select id from public.profiles where email = '${email}')`;
const createUser = (email, confirmed) =>
  sql(`insert into auth.users (id, aud, role, email, email_confirmed_at)
       values (gen_random_uuid(), 'authenticated', 'authenticated', '${email}', ${confirmed ? "now()" : "null"})`);
const confirm = (email) => `update auth.users set email_confirmed_at = now() where email = '${email}';`;
const status = (email) => sql(`select status from public.profiles where email = '${email}'`);
const activeAdmins = () =>
  sql(`select string_agg(p.email, ',' order by p.email) from public.user_roles r join public.profiles p on p.id = r.user_id
       where r.role = 'admin' and p.status = 'active'`);
const makeActiveAdmin = (email) =>
  sql(`update public.profiles set status = 'active' where email = '${email}' and status <> 'active';
       insert into public.user_roles (user_id, role) values (${uid(email)}, 'admin') on conflict do nothing;`);

try {
  const scratch = await startScratchDb();
  ({ sql, session } = scratch);
  stopScratch = scratch.stop;
  console.log(`# scratch container ${scratch.name}: applied ${scratch.migrations} migrations`);

  // ---- Unsupported isolation levels ---------------------------------------------------------------------
  createUser("owner@hm.test", true);
  createUser("rival@hm.test", true);
  for (const level of ["repeatable read", "serializable"]) {
    const r = trySql(`begin isolation level ${level}; select private.bootstrap_first_admin('owner@hm.test'); commit;`);
    check(!r.ok && r.err.includes("bootstrap_first_admin must run at READ COMMITTED isolation"),
      `I1 bootstrap is refused at ${level.toUpperCase()}`, r);
  }

  // ---- Concurrent bootstrap ---------------------------------------------------------------------------
  {
    const first = session("boot-a", "begin; select private.bootstrap_first_admin('owner@hm.test'); select pg_sleep(6); commit;");
    await waitFor(sleeping("boot-a"), "boot-a to hold the bootstrap lock");
    const second = session("boot-b", "select private.bootstrap_first_admin('rival@hm.test');");
    await waitFor(blockedOnLock("boot-b"), "boot-b to wait");
    check(true, "R1 a concurrent bootstrap waits for the first one");
    const [a, b] = await Promise.all([first, second]);
    check(a.ok && !b.ok && b.stderr.includes("already been bootstrapped"),
      "R1 exactly one concurrent bootstrap succeeds; the other is refused", { a: a.ok, b: b.stderr });
    check(activeAdmins() === "owner@hm.test", "R1 only the first owner is admin", activeAdmins());
  }

  // Second admin, for the last-admin races.
  createUser("admin2@hm.test", true);
  makeActiveAdmin("admin2@hm.test");

  for (const [level, statement] of [
    ["repeatable read", `delete from public.user_roles where user_id = ${uid("admin2@hm.test")} and role = 'admin';`],
    ["serializable", `update public.profiles set status = 'deactivated' where email = 'admin2@hm.test';`],
  ]) {
    const r = trySql(`begin isolation level ${level}; ${statement} commit;`);
    check(!r.ok && r.err.includes("Administrator changes must run at READ COMMITTED isolation"),
      `I2 removing an active admin is refused at ${level.toUpperCase()}`, r);
  }
  const rr = trySql(`begin isolation level repeatable read;
    update public.profiles set full_name = 'Renamed' where email = 'admin2@hm.test'; commit;`);
  check(rr.ok, "I3 changes that cannot remove an admin still work at REPEATABLE READ", rr);
  check(activeAdmins() === "admin2@hm.test,owner@hm.test", "I3 both admins are still active", activeAdmins());

  // ---- Concurrent last-admin changes ------------------------------------------------------------------
  const races = [
    ["R2 two admins deactivated concurrently",
      `update public.profiles set status = 'deactivated' where email = 'owner@hm.test';`,
      `update public.profiles set status = 'deactivated' where email = 'admin2@hm.test';`,
      "Cannot deactivate the last active administrator"],
    ["R3 two admin roles revoked concurrently",
      `delete from public.user_roles where user_id = ${uid("owner@hm.test")} and role = 'admin';`,
      `delete from public.user_roles where user_id = ${uid("admin2@hm.test")} and role = 'admin';`,
      "Cannot remove the admin role from the last active administrator"],
    ["R4 one admin deactivated while the other's role is revoked",
      `update public.profiles set status = 'deactivated' where email = 'owner@hm.test';`,
      `delete from public.user_roles where user_id = ${uid("admin2@hm.test")} and role = 'admin';`,
      "Cannot remove the admin role from the last active administrator"],
  ];
  for (const [label, firstChange, secondChange, refusal] of races) {
    makeActiveAdmin("owner@hm.test");
    makeActiveAdmin("admin2@hm.test");
    const first = session("race-a", `begin; ${firstChange} select pg_sleep(6); commit;`);
    await waitFor(sleeping("race-a"), "race-a to hold the admin lock");
    const second = session("race-b", secondChange);
    await waitFor(blockedOnLock("race-b"), "race-b to wait");
    const [a, b] = await Promise.all([first, second]);
    check(a.ok && !b.ok && b.stderr.includes(refusal), `${label}: the second change waits, then is refused`,
      { a: a.stderr || a.ok, b: b.stderr || b.ok });
    check(activeAdmins() === "admin2@hm.test", `${label}: exactly one active admin remains`, activeAdmins());
  }

  // ---- Invitation acceptance vs. the inviter being deactivated ------------------------------------------
  makeActiveAdmin("owner@hm.test");
  sql(`insert into public.account_invitations (email, invited_by) values ('race1@hm.test', ${uid("owner@hm.test")});`);
  createUser("race1@hm.test", false);
  {
    const deactivate = session("inv-a",
      `begin; update public.profiles set status = 'deactivated' where email = 'owner@hm.test'; select pg_sleep(6); commit;`);
    await waitFor(sleeping("inv-a"), "inv-a to hold the inviter row");
    const accept = session("inv-b", confirm("race1@hm.test"));
    await waitFor(blockedOnLock("inv-b"), "inv-b to wait");
    const [a, b] = await Promise.all([deactivate, accept]);
    check(a.ok && b.ok, "R5 acceptance waits for an in-flight deactivation of the inviter", { a: a.stderr, b: b.stderr });
    check(status("race1@hm.test") === "pending", "R5 the inviter was deactivated first, so the invitee stays pending", status("race1@hm.test"));
    check(sql(`select accepted_at is null from public.account_invitations where email = 'race1@hm.test'`) === "t",
      "R5 the invitation stays open");
  }

  makeActiveAdmin("owner@hm.test");
  sql(`insert into public.account_invitations (email, invited_by) values ('race2@hm.test', ${uid("owner@hm.test")});`);
  createUser("race2@hm.test", false);
  {
    const accept = session("inv-c", `begin; ${confirm("race2@hm.test")} select pg_sleep(6); commit;`);
    await waitFor(sleeping("inv-c"), "inv-c to hold the inviter row");
    const deactivate = session("inv-d", `update public.profiles set status = 'deactivated' where email = 'owner@hm.test';`);
    await waitFor(blockedOnLock("inv-d"), "inv-d to wait");
    const [c, d] = await Promise.all([accept, deactivate]);
    check(c.ok && d.ok, "R6 deactivating the inviter waits for an in-flight acceptance", { c: c.stderr, d: d.stderr });
    check(status("race2@hm.test") === "active" && status("owner@hm.test") === "deactivated",
      "R6 the acceptance completed while the inviter was active; the deactivation followed",
      { invitee: status("race2@hm.test"), inviter: status("owner@hm.test") });
  }

  // ---- Expired invitations -------------------------------------------------------------------------
  sql(`insert into public.account_invitations (email, invited_by, expires_at)
       values ('expired@hm.test', ${uid("admin2@hm.test")}, now() + interval '1 second'),
              ('valid@hm.test',   ${uid("admin2@hm.test")}, now() + interval '1 day');`);
  sql("select pg_sleep(1.5);");
  createUser("expired@hm.test", false);
  createUser("valid@hm.test", false);
  check(sql(`select invited_by is null from public.profiles where email = 'expired@hm.test'`) === "t",
    "E1 an expired invitation is not recorded as the new account's inviter");
  sql(confirm("expired@hm.test") + confirm("valid@hm.test"));
  check(status("expired@hm.test") === "pending", "E2 confirming against an expired invitation leaves the account pending", status("expired@hm.test"));
  check(status("valid@hm.test") === "active", "E2 control: a valid invitation still activates", status("valid@hm.test"));
  check(sql(`select accepted_at is null from public.account_invitations where email = 'expired@hm.test'`) === "t",
    "E3 the expired invitation is not accepted");

  const reinvite = trySql(`insert into public.account_invitations (email, invited_by) values ('expired@hm.test', ${uid("admin2@hm.test")});`);
  check(!reinvite.ok && reinvite.err.includes("account_invitations_one_open_per_email"),
    "E4 an expired but unrevoked invitation still blocks a new one for the same email", reinvite);
  const revoke = trySql(`update public.account_invitations set revoked_at = now() where email = 'expired@hm.test';
    insert into public.account_invitations (email, invited_by) values ('expired@hm.test', ${uid("admin2@hm.test")});`);
  check(revoke.ok, "E4 after revoking it, the email can be invited again", revoke);

  // ---- Concurrent lead-to-client conversion (design 08 rev. 4, §9.1 T4) -------------------------------
  // Each session acts like a PostgREST request from the active admin: JWT claims, then role authenticated.
  const asAdmin = `do $$ begin perform set_config('request.jwt.claims',
      (select json_build_object('role', 'authenticated', 'sub', id)::text from public.profiles where email = 'admin2@hm.test'), false);
    end $$; set role authenticated;`;
  const wonLead = (name) =>
    sql(`insert into public.leads (company_name, contact_name, email, city, owner_id, created_by, sourced_by)
         values ('${name}', 'Contact', 'contact@${name.toLowerCase()}.test', 'Riyadh', ${uid("admin2@hm.test")}, ${uid("admin2@hm.test")}, ${uid("admin2@hm.test")})
         returning id;`).split("\n")[0];
  const confirmWon = (id) => sql(`update public.leads set stage = 'won', contract_confirmed_at = now() where id = '${id}';`);
  const conversionCounts = (id) =>
    sql(`select (select count(*) from public.clients where source_lead_id = '${id}') || '/' ||
                (select count(*) from public.client_private p join public.clients c on c.id = p.client_id where c.source_lead_id = '${id}') || '/' ||
                (select count(*) from public.lead_activities where lead_id = '${id}' and kind = 'converted_to_client')`);
  const rpcResult = (out) => out.split("\n").find((l) => /\|(true|false)$/.test(l)) ?? "";

  const conversionRaces = [
    ["C1 two RPC conversions at the same time", "rpc", "rpc"],
    ["C2 a direct insert holding the lead while the RPC converts it", "direct", "rpc"],
    ["C3 an RPC conversion holding the lead while a direct insert tries", "rpc", "direct"],
  ];
  for (const [label, first, second] of conversionRaces) {
    const lead = wonLead(`Race${conversionRaces.findIndex((r) => r[0] === label)}`);
    confirmWon(lead);
    const call = (kind) => kind === "rpc"
      ? `select client_id || '|' || created from public.convert_lead_to_client('${lead}');`
      : `insert into public.clients (source_lead_id) values ('${lead}') returning id || '|true';`;
    const a = session("conv-a", `${asAdmin} begin; ${call(first)} select pg_sleep(6); commit;`);
    await waitFor(sleeping("conv-a"), "conv-a to hold the new client row");
    const b = session("conv-b", `${asAdmin} ${call(second)}`);
    await waitFor(blockedOnLock("conv-b"), "conv-b to wait for the first conversion");
    const [ra, rb] = await Promise.all([a, b]);
    const clientId = sql(`select id from public.clients where source_lead_id = '${lead}'`);
    check(ra.ok && rpcResult(ra.stdout) === `${clientId}|true`, `${label}: the first request creates the client`, ra.stdout || ra.stderr);
    if (second === "rpc") {
      check(rb.ok && rpcResult(rb.stdout) === `${clientId}|false`, `${label}: the second returns the same client with created = false`, rb.stdout || rb.stderr);
    } else {
      check(!rb.ok && rb.stderr.includes("clients_source_lead_id_key"), `${label}: the second gets a unique violation`, rb.stderr || rb.stdout);
    }
    check(conversionCounts(lead) === "1/1/1", `${label}: one client, one private row, one activity`, conversionCounts(lead));
  }

  // ---- Concurrent workflow actions on one task (design 08 rev. 4, §4.2 / §9.5) ----------------------------
  // The second request waits for the first one's row lock, then the guard checks its transition against the
  // committed state: an action that is no longer allowed fails, and no duplicate or contradictory history is left.
  const asAdminSql = (query) => sql(`${asAdmin} ${query}`).split("\n").filter((l) => /^[0-9a-f-]{36}$/.test(l))[0];
  const raceClient = asAdminSql(`insert into public.clients (name) values ('Race client') returning id;`);
  const raceProject = asAdminSql(`insert into public.projects (client_id, name) values ('${raceClient}', 'Race project') returning id;`);
  const taskIn = (state) => {
    const id = asAdminSql(`insert into public.tasks (project_id, title, kind, assigned_to) values ('${raceProject}', 'Race ${state}', 'video', ${uid("admin2@hm.test")}) returning id;`);
    sql(`${asAdmin} select public.start_task('${id}'); select public.submit_task('${id}');
         ${state === "approved" ? `select public.review_task('${id}', 'approve_without_client');` : ""}`);
    return id;
  };
  const taskRow = (id) => sql(`select status || '|' || (approved_at is not null) || '|' || (delivered_at is not null) || '|' || coalesce(delivery_url, '-')
    || '|' || (select count(*) from public.task_events e where e.task_id = t.id) from public.tasks t where id = '${id}'`);
  const events = (id) => Number(taskRow(id).split("|")[4]);
  const taskRaces = [
    ["T1 two identical approvals at the same time", "internal_review",
      (id) => `select public.review_task('${id}', 'send_to_client');`, (id) => `select public.review_task('${id}', 'send_to_client');`,
      false, (id, base) => taskRow(id) === `client_review|false|false|-|${base + 1}`],
    ["T2 a delivery holding the task while the manager reopens it", "approved",
      (id) => `select public.deliver_task('${id}', 'https://drive.example/race');`, (id) => `select public.reopen_task('${id}', 'client', 'late change');`,
      true, (id, base) => taskRow(id) === `changes_requested|false|false|https://drive.example/race|${base + 2}`],
    ["T3 a reopen holding the task while the owner delivers", "approved",
      (id) => `select public.reopen_task('${id}', 'internal', 'not right');`, (id) => `select public.deliver_task('${id}', 'https://drive.example/race');`,
      false, (id, base) => taskRow(id) === `changes_requested|false|false|-|${base + 1}`],
  ];
  for (const [label, state, first, second, secondAllowed, finalOk] of taskRaces) {
    const id = taskIn(state);
    const base = events(id);
    const app = `task-${label.slice(0, 2).toLowerCase()}`;
    const a = session(`${app}-a`, `${asAdmin} begin; ${first(id)} select pg_sleep(6); commit;`);
    await waitFor(sleeping(`${app}-a`), `${app}-a to hold the task`);
    const b = session(`${app}-b`, `${asAdmin} ${second(id)}`);
    await waitFor(blockedOnLock(`${app}-b`), `${app}-b to wait for the first action`);
    const [ra, rb] = await Promise.all([a, b]);
    check(ra.ok, `${label}: the first action succeeds`, ra.stderr);
    check(rb.ok === secondAllowed, `${label}: the second ${secondAllowed ? "is still valid and succeeds" : "is refused against the new state"}`, rb.stderr || rb.stdout);
    check(finalOk(id, base), `${label}: consistent final state and exactly one history event per applied action`, taskRow(id));
  }
} catch (error) {
  failed += 1;
  console.log(`not ok - harness error: ${error.message}`);
} finally {
  check(stopScratch(), "Z the scratch container was removed");
  console.log(`1..${count}`);
  if (failed) {
    console.log(`# failed ${failed}`);
    process.exitCode = 1;
  }
}
