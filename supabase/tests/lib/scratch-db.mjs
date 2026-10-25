// A throwaway Postgres for tests: a new container from the same image as Supabase Local, with no network,
// every migration in supabase/migrations applied, and removed by stop(). It never touches Supabase Local.
//
// The scratch database has no Auth server: auth.users rows are inserted directly, and the two columns that
// GoTrue's own migrations add (email_confirmed_at, is_anonymous) are added first.

import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const LOCAL_DB = "supabase_db_housemedia-crm";
const MIGRATIONS = join(import.meta.dirname, "..", "..", "migrations");

/**
 * @param {{ until?: string }} [options] `until`: apply migrations only up to and including this file name; the rest
 *   are returned as `pending` and applied by `applyPending()` (upgrade tests).
 */
export async function startScratchDb({ until } = {}) {
  const name = `hm-scratch-${randomUUID().slice(0, 8)}`;
  const image = execFileSync("docker", ["inspect", LOCAL_DB, "--format", "{{.Config.Image}}"], { encoding: "utf8" }).trim();

  const psqlArgs = (user, app, extra = []) => [
    "exec", "-i", "-e", `PGAPPNAME=${app}`, name,
    "psql", "-U", user, "-d", "postgres", "-X", "-q", "-v", "ON_ERROR_STOP=1", ...extra,
  ];

  // Runs SQL and returns trimmed unaligned output; throws (with stderr) on error.
  const sql = (query, user = "postgres") =>
    execFileSync("docker", psqlArgs(user, "hm-test", ["-At"]), {
      input: query,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
    }).trim();

  // Runs a script in its own session; resolves with its outcome instead of throwing.
  const session = (app, query, extra = ["-At"]) =>
    new Promise((resolve) => {
      const child = spawn("docker", psqlArgs("postgres", app, extra));
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk) => (stdout += chunk));
      child.stderr.on("data", (chunk) => (stderr += chunk));
      child.on("close", (code) => resolve({ ok: code === 0, stdout: stdout.trim(), stderr: stderr.trim() }));
      child.stdin.end(query);
    });

  const stop = () => {
    try {
      execFileSync("docker", ["rm", "-f", name], { stdio: "ignore" });
    } catch {
      // Already gone.
    }
    return execFileSync("docker", ["ps", "-a", "--filter", `name=${name}`, "--format", "{{.Names}}"], { encoding: "utf8" }).trim() === "";
  };

  try {
    execFileSync("docker", ["run", "-d", "--rm", "--name", name, "--network", "none",
      "-e", `POSTGRES_PASSWORD=${randomUUID()}`, image], { stdio: "ignore" });
    const deadline = Date.now() + 120000;
    for (;;) {
      try {
        execFileSync("docker", ["exec", name, "pg_isready", "-U", "postgres", "-h", "localhost"], { stdio: "ignore" });
        sql("select 1");
        break;
      } catch {
        if (Date.now() > deadline) throw new Error("scratch database did not start");
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
    sql(`alter table auth.users
           add column if not exists email_confirmed_at timestamptz,
           add column if not exists is_anonymous boolean not null default false;`, "supabase_admin");
    // The image's auth.uid() / role() / jwt() predate GoTrue's migrations (they read only the legacy
    // request.jwt.claim.* settings). Copy the current definitions from Supabase Local (read-only lookup).
    const authFunctions = execFileSync("docker", [
      "exec", "-i", "-e", "PGOPTIONS=-c default_transaction_read_only=on", LOCAL_DB,
      "psql", "-U", "postgres", "-d", "postgres", "-X", "-At",
      "-c", "select string_agg(pg_get_functiondef(p.oid), E';\\n') || ';' from pg_proc p where p.pronamespace = 'auth'::regnamespace and p.proname in ('uid', 'role', 'jwt')",
    ], { encoding: "utf8" }).trim();
    sql(authFunctions, "supabase_admin");
    const all = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
    if (until && !all.includes(until)) throw new Error(`unknown migration ${until}`);
    const files = until ? all.slice(0, all.indexOf(until) + 1) : all;
    // singleTransaction: each file inside BEGIN … COMMIT, as `supabase db push` applies a migration.
    const apply = (list, singleTransaction = false) => {
      for (const file of list) {
        const body = readFileSync(join(MIGRATIONS, file), "utf8");
        try {
          sql(singleTransaction ? `begin;\n${body}\ncommit;` : body);
        } catch (error) {
          throw new Error(`migration ${file} failed: ${error.stderr ?? error.message}`);
        }
      }
    };
    apply(files);
    const pending = all.slice(files.length);
    const applyPending = ({ singleTransaction = false } = {}) => apply(pending, singleTransaction);
    return { name, sql, session, stop, migrations: files.length, pending, applyPending };
  } catch (error) {
    stop();
    throw error;
  }
}
