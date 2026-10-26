// Restore drill: proves a data backup can rebuild a working HouseMedia CRM on a NEW, ISOLATED Supabase stack.
//
//   npm run backup:drill                              rehearse with a fresh data dump of Supabase Local (read-only)
//   npm run backup:drill -- --data <data.sql>         rehearse with a real backup (e.g. production), on this machine
//
// Strategy (docs/release/FREE_LAUNCH_PLAN.md §6): the schema comes from this repository's migrations — they recreate
// the extensions, tables, RLS policies, functions, grants, the migration history AND the triggers on auth.users that
// `supabase db dump`'s schema dump leaves out (it excludes the auth schema) — and the data comes from Supabase's
// documented data-only dump (`db dump --data-only --use-copy`), loaded with triggers disabled
// (session_replication_role = replica), as Supabase's restore guide does.
//
// What the drill does:
//   1. starts a throwaway Supabase stack (project id "hm-restore-drill", ports 553xx, only db/auth/rest/gateway) in a
//      temporary folder, which applies every migration in supabase/migrations;
//   2. loads the data dump in one transaction;
//   3. checks: every table's row count equals the dump's; every table's rows are identical (sorted re-dump); the
//      auth.users triggers exist; RLS is on everywhere; migration history equals the repository;
//   4. checks the restored stack works: a new account gets its profile (auth trigger), and — with --from-local, or
//      when DRILL_EMAIL / DRILL_PASSWORD are set in the environment — an existing user signs in with their old password
//      and reads data through RLS, while a member still cannot read private client contacts;
//   5. stops the drill stack and deletes its volumes and the temporary files (the dump holds personal data).
// It never writes to Supabase Local's data (only `supabase db dump --local`, which reads) and never contacts a hosted
// project. Passwords, keys and row contents are never printed.

import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";

const ROOT = join(import.meta.dirname, "..");
const DRILL_ID = "hm-restore-drill";
const DRILL_DB = `supabase_db_${DRILL_ID}`;
const args = process.argv.slice(2);
const dataArg = args.includes("--data") ? resolve(args[args.indexOf("--data") + 1]) : null;
const fromLocal = !dataArg;
const work = join(tmpdir(), `${DRILL_ID}-${randomUUID().slice(0, 8)}`);

let count = 0;
let failed = 0;
function check(condition, description, detail) {
  count += 1;
  if (condition) console.log(`ok ${count} - ${description}`);
  else {
    failed += 1;
    console.log(`not ok ${count} - ${description}`);
    if (detail !== undefined) console.log(`#   ${typeof detail === "string" ? detail : JSON.stringify(detail).slice(0, 1500)}`);
  }
}
const npx = (cliArgs, opts = {}) =>
  execFileSync(process.platform === "win32" ? "npx.cmd" : "npx", cliArgs, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32", maxBuffer: 512 * 1024 * 1024, ...opts });
const psql = (container, sql, extra = []) =>
  execFileSync("docker", ["exec", "-i", container, "psql", "-U", "supabase_admin", "-d", "postgres", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-At", ...extra],
    { input: sql, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], maxBuffer: 512 * 1024 * 1024 }).trim();
const readOnly = (sql) =>
  execFileSync("docker", ["exec", "-i", "-e", "PGOPTIONS=-c default_transaction_read_only=on", "supabase_db_housemedia-crm", "psql", "-U", "postgres", "-d", "postgres", "-X", "-At"],
    { input: sql, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();

/** COPY blocks of a data-only dump: { "schema.table": [row lines] }. */
function copyBlocks(text) {
  const blocks = {};
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const m = lines[i].match(/^COPY "([^"]+)"\."([^"]+)" /);
    if (!m) continue;
    const rows = [];
    for (i += 1; i < lines.length && lines[i] !== "\\."; i += 1) rows.push(lines[i]);
    blocks[`${m[1]}.${m[2]}`] = rows;
  }
  return blocks;
}
const digest = (rows) => createHash("sha256").update([...rows].sort().join("\n")).digest("hex");

let drillStarted = false;
let seed = null; // synthetic data created in Supabase Local for --from-local; removed in `finally`
try {
  mkdirSync(work, { recursive: true });

  // ---- 0. The data to restore -------------------------------------------------------------------------------
  let dataFile = dataArg;
  let accounts = null;
  if (fromLocal) {
    // Known passwords for two local test accounts, so the restored stack can be signed in to (local only), and a small
    // synthetic business data set made through the real API (removed again at the end), so the drill restores more
    // than empty tables.
    const local = await import("../e2e/lib/local-accounts.mjs");
    const status = local.localStatus();
    accounts = {
      admin: await local.ensureTestAccount(status, "e2e-admin@example.com", ["admin"]),
      member: await local.ensureTestAccount(status, "e2e-designer@example.com"),
    };
    seed = { sql: local.localSql, lit: local.lit, tag: `Drill ${randomUUID().slice(0, 6)}` };
    const admin = await local.signedInClient(status, accounts.admin);
    const must = ({ data, error }) => { if (error) throw new Error(`seed: ${error.message}`); return data; };
    const lead = (name) => local.localSql(`insert into public.leads (company_name, contact_name, email, phone, city, country_code, owner_id, created_by, sourced_by)
      values (${local.lit(`${seed.tag} ${name}`)}, 'Drill Contact', ${local.lit(`contact-${name.toLowerCase()}@drill.example`)}, '+966 50 000 0000', 'Riyadh', 'SA',
      ${local.lit(accounts.admin.id)}, ${local.lit(accounts.admin.id)}, ${local.lit(accounts.admin.id)}) returning id;`).split("\n")[0];
    const won = lead("Won");
    lead("Prospect");
    local.localSql(`update public.leads set stage = 'won', contract_confirmed_at = now() where id = ${local.lit(won)};
      insert into public.follow_ups (lead_id, title, type, due_at, assigned_to, created_by)
      values (${local.lit(won)}, 'Kick-off call', 'call', now() + interval '2 days', ${local.lit(accounts.admin.id)}, ${local.lit(accounts.admin.id)});`);
    const clientId = must(await admin.rpc("convert_lead_to_client", { lead: won }))[0].client_id;
    must(await admin.from("client_private").update({ notes: "Prefers WhatsApp" }).eq("client_id", clientId).select());
    const project = must(await admin.from("projects").insert({ client_id: clientId, name: `${seed.tag} campaign` }).select("id").single());
    const task = async (title) => must(await admin.from("tasks").insert({ project_id: project.id, title, kind: "video", assigned_to: accounts.member.id, due_date: "2030-01-15" }).select("id").single()).id;
    const delivered = await task("Launch reel");
    for (const [fn, params] of [["start_task", {}], ["submit_task", {}], ["review_task", { decision: "send_to_client" }],
      ["record_client_decision", { decision: "approved", note: "Approved by phone" }], ["deliver_task", { url: "https://drive.example/reel-final" }]]) {
      must(await admin.rpc(fn, { task: delivered, ...params }));
    }
    must(await admin.rpc("set_task_blocked", { task: await task("Teaser"), reason: "Waiting for footage" }));
    seed.clientId = clientId;
    seed.leadIds = [won, local.localSql(`select id from public.leads where company_name = ${local.lit(`${seed.tag} Prospect`)}`)];
    dataFile = join(work, "data.sql");
    npx(["supabase", "db", "dump", "--local", "--data-only", "--use-copy", "-x", "storage.buckets_vectors", "-x", "storage.vector_indexes", "-f", dataFile], { cwd: ROOT });
  } else if (process.env.DRILL_EMAIL && process.env.DRILL_PASSWORD) {
    accounts = { admin: { email: process.env.DRILL_EMAIL, password: process.env.DRILL_PASSWORD } };
  }
  if (!existsSync(dataFile)) throw new Error(`data dump not found: ${dataFile}`);
  const dumped = copyBlocks(readFileSync(dataFile, "utf8"));
  const appTables = Object.keys(dumped).filter((t) => /^(public|private)\./.test(t));
  console.log(`# data dump: ${Object.keys(dumped).length} tables (${appTables.length} public/private), ${(readFileSync(dataFile).length / 1024).toFixed(0)} KB`);
  check(dumped["auth.users"] !== undefined && appTables.length > 0, "the data dump contains auth.users and the application tables");

  // ---- 1. A fresh, isolated Supabase stack with the repository's migrations --------------------------------------
  const config = readFileSync(join(ROOT, "supabase", "config.toml"), "utf8")
    .replace(/^project_id = .*$/m, `project_id = "${DRILL_ID}"`)
    .replace(/\b543(\d\d)\b/g, "553$1")
    .replace(/inspector_port = 8083/, "inspector_port = 8093");
  mkdirSync(join(work, "supabase"), { recursive: true });
  writeFileSync(join(work, "supabase", "config.toml"), config);
  cpSync(join(ROOT, "supabase", "migrations"), join(work, "supabase", "migrations"), { recursive: true });
  cpSync(join(ROOT, "supabase", "templates"), join(work, "supabase", "templates"), { recursive: true });
  // Reuse the Postgres image Supabase Local already runs (no multi-GB download); the CLI reads this pin file.
  try {
    const image = execFileSync("docker", ["inspect", "supabase_db_housemedia-crm", "--format", "{{.Config.Image}}"], { encoding: "utf8" }).trim();
    mkdirSync(join(work, "supabase", ".temp"), { recursive: true });
    writeFileSync(join(work, "supabase", ".temp", "postgres-version"), image.split(":").pop());
  } catch {
    // Supabase Local not present: the CLI's default image is used.
  }
  drillStarted = true;
  npx(["supabase", "start", "--workdir", work, "-x", "realtime,storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor"], { cwd: work });
  const drill = JSON.parse(npx(["supabase", "status", "--workdir", work, "-o", "json"], { cwd: work }));
  if (!/^http:\/\/(127\.0\.0\.1|localhost):553/.test(drill.API_URL)) throw new Error("the drill stack is not on its own local ports");
  const migrations = execFileSync("git", ["ls-files", "supabase/migrations"], { cwd: ROOT, encoding: "utf8" }).trim().split("\n").map((f) => f.match(/(\d{14})_/)[1]);
  check(psql(DRILL_DB, "select string_agg(version, ',' order by version) from supabase_migrations.schema_migrations;") === migrations.join(","),
    `the fresh stack has the repository's ${migrations.length} migrations in its history`);
  const empty = psql(DRILL_DB, "select (select count(*) from auth.users) + (select count(*) from public.profiles) + (select count(*) from public.leads);");
  check(empty === "0", "the fresh stack starts empty (nothing to overwrite)");

  // ---- 2. Restore the data -------------------------------------------------------------------------------------
  execFileSync("docker", ["cp", dataFile, `${DRILL_DB}:/tmp/data.sql`]);
  let restoreError = null;
  try {
    execFileSync("docker", ["exec", DRILL_DB, "psql", "-U", "supabase_admin", "-d", "postgres", "-X", "-q", "--single-transaction", "-v", "ON_ERROR_STOP=1",
      "-c", "SET session_replication_role = replica", "-f", "/tmp/data.sql"], { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
  } catch (error) {
    restoreError = String(error.stderr ?? error.message).split("\n").filter(Boolean).slice(-3).join(" | ");
  } finally {
    execFileSync("docker", ["exec", DRILL_DB, "rm", "-f", "/tmp/data.sql"]);
  }
  check(restoreError === null, "the data dump loads into the fresh stack in one transaction (triggers disabled, as documented)", restoreError);

  // ---- 3. Completeness -------------------------------------------------------------------------------------
  const countMismatch = Object.entries(dumped).filter(([t, rows]) => {
    const [s, n] = t.split(".");
    return psql(DRILL_DB, `select count(*) from "${s}"."${n}";`) !== String(rows.length);
  }).map(([t]) => t);
  check(countMismatch.length === 0, `row counts match the dump for all ${Object.keys(dumped).length} tables`, countMismatch);
  const redumpFile = join(work, "redump.sql");
  npx(["supabase", "db", "dump", "--db-url", drill.DB_URL, "--data-only", "--use-copy", // the drill stack's own local URL
    "-x", "storage.buckets_vectors", "-x", "storage.vector_indexes", "-f", redumpFile], { cwd: work });
  const redumped = copyBlocks(readFileSync(redumpFile, "utf8"));
  const contentMismatch = [...appTables, "auth.users", "auth.identities"].filter((t) => dumped[t] && digest(dumped[t]) !== digest(redumped[t] ?? []));
  check(contentMismatch.length === 0, "every application table, auth.users and auth.identities are identical to the backup, row for row", contentMismatch);
  rmSync(redumpFile, { force: true });
  check(psql(DRILL_DB, `select string_agg(tgname, ',' order by tgname) from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal;`)
    === "on_auth_user_created,on_auth_user_email_changed,on_auth_user_email_confirmed", "the application's triggers on auth.users are in place");
  check(psql(DRILL_DB, `select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity;`) === "0",
    "row level security is on for every public table");
  if (fromLocal) {
    const schemaOf = (container) => execFileSync("docker", ["exec", container, "pg_dump", "-U", "supabase_admin", "-d", "postgres", "--schema-only", "-n", "public", "-n", "private"],
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split(/\r?\n/).filter((l) => l && !l.startsWith("--") && !/^\\(un)?restrict /.test(l)).join("\n");
    check(schemaOf(DRILL_DB) === schemaOf("supabase_db_housemedia-crm"), "the restored schema, grants and policies are identical to the source");
    const sourceCounts = readOnly(`select (select count(*) from auth.users) || '/' || (select count(*) from public.leads) || '/' || (select count(*) from public.clients);`);
    check(psql(DRILL_DB, `select (select count(*) from auth.users) || '/' || (select count(*) from public.leads) || '/' || (select count(*) from public.clients);`) === sourceCounts,
      "users, leads and clients match the source database");
  }

  // ---- 4. The restored stack works ------------------------------------------------------------------------
  const publishable = drill.PUBLISHABLE_KEY ?? drill.ANON_KEY;
  const secret = drill.SECRET_KEY ?? drill.SERVICE_ROLE_KEY;
  const newEmail = `drill-${randomUUID().slice(0, 6)}@example.com`;
  const created = await createClient(drill.API_URL, secret, { auth: { persistSession: false } }).auth.admin.createUser({ email: newEmail, email_confirm: false });
  check(!created.error && psql(DRILL_DB, `select status from public.profiles where email = '${newEmail}';`) === "pending",
    "a new account on the restored stack gets its profile (auth triggers work)", created.error?.message);
  if (accounts) {
    const signIn = async (account) => {
      const client = createClient(drill.API_URL, publishable, { auth: { persistSession: false } });
      const { error } = await client.auth.signInWithPassword({ email: account.email, password: account.password });
      return { client, error };
    };
    const admin = await signIn(accounts.admin);
    check(!admin.error, "an existing user signs in on the restored stack with their old password", admin.error?.code);
    if (!admin.error) {
      const leads = await admin.client.from("leads").select("id", { count: "exact", head: true });
      const total = psql(DRILL_DB, "select count(*) from public.leads;");
      check(!leads.error && String(leads.count) === total && Number(total) > 0, "the restored leads are readable through the API under RLS", { api: leads.count, db: total });
      if (seed) {
        const client = await admin.client.from("clients").select("name, client_private(email, notes)").eq("id", seed.clientId).single();
        const events = await admin.client.from("task_events").select("kind").eq("task_id", (await admin.client.from("tasks").select("id").eq("title", "Launch reel").single()).data?.id);
        check(!client.error && client.data?.client_private?.notes === "Prefers WhatsApp" && client.data.client_private.email?.endsWith("@drill.example"),
          "the admin reads the restored client with its private contact details", client.error?.message);
        check(!events.error && ["delivered", "client_approved"].every((k) => events.data.some((e) => e.kind === k)),
          "the restored task keeps its full workflow history (approval, delivery)", events.data?.map((e) => e.kind));
      }
    }
    if (accounts.member) {
      const member = await signIn(accounts.member);
      const contacts = member.error ? null : await member.client.from("client_private").select("client_id");
      const ownTasks = member.error ? null : await member.client.from("tasks").select("title");
      check(!member.error && contacts && !contacts.error && contacts.data.length === 0, "after the restore a member still cannot read private client contacts");
      if (seed) check(ownTasks && !ownTasks.error && ownTasks.data.length >= 2, "the member sees their restored tasks", ownTasks?.data?.length);
    }
  }
} catch (error) {
  failed += 1;
  console.log(`not ok - drill error: ${String(error.stderr ?? error.message).split("\n").filter(Boolean).slice(-2).join(" | ")}`);
} finally {
  // Cleanup must survive any failure (even Docker going away): the temporary folder holds the dump, so it goes first.
  const dumpCopy = join(work, "data.sql");
  try {
    rmSync(work, { recursive: true, force: true });
  } catch {
    // checked below
  }
  check(!existsSync(work) && !existsSync(dumpCopy), "temporary files (including the dump) were deleted", work);
  if (seed?.leadIds) {
    try {
      const { sql, lit } = seed;
      const client = lit(seed.clientId);
      const tasks = `select t.id from public.tasks t join public.projects p on p.id = t.project_id where p.client_id = ${client}`;
      const leads = seed.leadIds.filter(Boolean).map(lit).join(", ");
      sql(`delete from public.task_events where task_id in (${tasks}); delete from public.task_links where task_id in (${tasks});
           delete from public.tasks where id in (${tasks}); delete from public.projects where client_id = ${client};
           delete from public.client_private where client_id = ${client}; delete from public.clients where id = ${client};
           delete from public.follow_ups where lead_id in (${leads}); delete from public.lead_activities where lead_id in (${leads});
           delete from public.lead_stage_history where lead_id in (${leads}); delete from public.leads where id in (${leads});`);
      check(sql(`select count(*) from public.leads where id in (${leads})`) === "0", "the synthetic drill data was removed from Supabase Local");
    } catch (error) {
      check(false, "the synthetic drill data was removed from Supabase Local", String(error.message).split("\n")[0]);
    }
  }
  if (drillStarted) {
    let left = "unknown (Docker unavailable)";
    try {
      // Only this project id; never `--all`, which would also stop Supabase Local.
      npx(["supabase", "stop", "--project-id", DRILL_ID, "--no-backup"], { cwd: ROOT });
    } catch {
      // reported below
    }
    try {
      left = execFileSync("docker", ["ps", "-a", "--filter", `name=${DRILL_ID}`, "--format", "{{.Names}}"], { encoding: "utf8" }).trim();
    } catch {
      // Docker unavailable: reported as not cleaned
    }
    check(left === "", `the drill stack was stopped and its data volumes deleted (if not: npx supabase stop --project-id ${DRILL_ID} --no-backup)`, left);
  }
  console.log(`1..${count}`);
  if (failed) {
    console.log(`# failed ${failed}`);
    process.exitCode = 1;
  }
}
