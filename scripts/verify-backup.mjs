// Checks that a database backup (pg_dump custom format, -Fc) is readable and complete before anyone relies on it.
//
//   node scripts/verify-backup.mjs <path/to/backup.dump>
//
// Uses pg_restore from the Supabase Postgres image already used by Supabase Local (docker), so no local PostgreSQL
// tools are needed. Read-only: it lists the archive's table of contents and never connects to any database.
// It confirms that the archive opens, that it holds the data of every CRM table and of auth.users (the accounts),
// and reports whether the delivery tables (D-1 … D-3) are in it. Exit code 1 if anything required is missing.

import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

const file = process.argv[2];
if (!file || !existsSync(file)) {
  console.error("Usage: node scripts/verify-backup.mjs <backup.dump>   (a pg_dump -Fc archive)");
  process.exit(2);
}
const image = (() => {
  try {
    return execFileSync("docker", ["inspect", "supabase_db_housemedia-crm", "--format", "{{.Config.Image}}"], { encoding: "utf8" }).trim();
  } catch {
    return "postgres:17"; // fallback when Supabase Local is not installed: any image whose pg_restore is >= the server version
  }
})();

const REQUIRED = ["auth.users", "public.profiles", "public.user_roles", "public.account_invitations", "public.leads",
  "public.lead_collaborators", "public.lead_stage_history", "public.lead_activities", "public.follow_ups"];
const DELIVERY = ["public.clients", "public.client_private", "public.projects", "public.tasks", "public.task_links", "public.task_events"];

let toc;
try {
  toc = execFileSync("docker", ["run", "--rm", "--network", "none", "-v", `${resolve(dirname(file))}:/backup:ro`, "--entrypoint", "pg_restore",
    image, "--list", `/backup/${basename(file)}`], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
} catch (error) {
  console.error(`FAIL the archive could not be read: ${String(error.stderr ?? error.message).split("\n")[0]}`);
  process.exit(1);
}
const data = new Set([...toc.matchAll(/TABLE DATA (\S+) (\S+) /g)].map((m) => `${m[1]}.${m[2]}`));
const missing = REQUIRED.filter((t) => !data.has(t));
const delivery = DELIVERY.filter((t) => data.has(t));

console.log(`archive: ${basename(file)} (${(statSync(file).size / 1024 / 1024).toFixed(1)} MB), ${toc.split("\n").filter((l) => l && !l.startsWith(";")).length} entries`);
console.log(`required table data: ${REQUIRED.length - missing.length}/${REQUIRED.length}${missing.length ? ` — MISSING: ${missing.join(", ")}` : ""}`);
console.log(`delivery tables (D-1 … D-3): ${delivery.length === DELIVERY.length ? "present" : delivery.length === 0 ? "absent (backup taken before the delivery migrations)" : `PARTIAL: ${delivery.join(", ")}`}`);
console.log(`migration history table: ${data.has("supabase_migrations.schema_migrations") ? "present" : "absent"}`);
if (missing.length || (delivery.length > 0 && delivery.length < DELIVERY.length)) {
  console.log("RESULT: NOT USABLE as a full backup");
  process.exit(1);
}
console.log("RESULT: readable and complete for the CRM tables");
