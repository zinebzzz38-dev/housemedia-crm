// Takes a backup of a HouseMedia CRM database in the format the restore drill and the recovery procedure use.
//
//   SUPABASE_DB_URL must be set in the environment (Dashboard → Connect → Session pooler string, with the password):
//     PowerShell:  $env:SUPABASE_DB_URL = Read-Host -MaskInput   then   npm run backup -- --out D:\HouseMediaBackups
//   Rehearsal against Supabase Local (no variable needed):          npm run backup -- --local --out <folder>
//
// Writes <out>/housemedia-<UTC timestamp>/ containing:
//   data.sql       Supabase's documented data-only dump (all application data, auth users and identities); this is
//                  what `npm run backup:drill -- --data <file>` and the recovery procedure restore;
//   schema.sql     the schema dump, for reference and comparison (it excludes the auth schema, so it is NOT used to
//                  restore: the repository's migrations are);
//   history.sql    the database's migration history (supabase_migrations), which the data dump leaves out;
//   full.dump      an independent pg_dump custom-format archive of the whole database (second copy; check it with
//                  `npm run backup:verify -- <file>`);
//   manifest.json  rows per table (from the dump itself), SHA-256 of each file, the database's and the repository's
//                  migration versions, CLI version.
// Keeps the newest --keep backups in <out> (default 8) and deletes older ones. Never prints the connection string,
// passwords or any row content. <out> must be outside the repository (backups contain personal data).

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const args = process.argv.slice(2);
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const local = args.includes("--local");
const out = opt("--out") ? resolve(opt("--out")) : null;
const keep = Number(opt("--keep") ?? 8);
const dbUrl = process.env.SUPABASE_DB_URL;

if (!out) fail("Give a destination folder outside the repository: --out <folder>");
if (!relative(ROOT, out).startsWith("..") && !relative(ROOT, out).startsWith("backups")) fail("The destination must be outside the repository (or its git-ignored backups/ folder).");
if (!local && !dbUrl) fail("Set SUPABASE_DB_URL in the environment first (it is never printed), or use --local for a rehearsal.");
if (!Number.isInteger(keep) || keep < 1) fail("--keep must be a positive whole number.");

function fail(message) {
  console.error(message);
  process.exit(2);
}
const npx = (cliArgs) =>
  execFileSync(process.platform === "win32" ? "npx.cmd" : "npx", cliArgs, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32", maxBuffer: 512 * 1024 * 1024 });
const source = local ? ["--local"] : ["--db-url", dbUrl];
const redact = (text) => (dbUrl ? String(text).replaceAll(dbUrl, "<SUPABASE_DB_URL>") : String(text));
const sha256 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "Z");
const dir = join(out, `housemedia-${stamp}`);
mkdirSync(dir, { recursive: true });

try {
  // 1–2. Supabase's documented dumps (https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore).
  npx(["supabase", "db", "dump", ...source, "--data-only", "--use-copy", "-x", "storage.buckets_vectors", "-x", "storage.vector_indexes", "-f", join(dir, "data.sql")]);
  npx(["supabase", "db", "dump", ...source, "-f", join(dir, "schema.sql")]);
  // The database's own migration history (not in the data dump): tells a restore which repository version to use.
  npx(["supabase", "db", "dump", ...source, "--data-only", "--use-copy", "--schema", "supabase_migrations", "-f", join(dir, "history.sql")]);

  // 3. Independent full archive with pg_dump from the Supabase Postgres image (same major version as the server).
  const image = (() => {
    try {
      return execFileSync("docker", ["inspect", "supabase_db_housemedia-crm", "--format", "{{.Config.Image}}"], { encoding: "utf8" }).trim();
    } catch {
      return "postgres:17";
    }
  })();
  if (local) {
    execFileSync("docker", ["exec", "supabase_db_housemedia-crm", "pg_dump", "-U", "postgres", "-d", "postgres", "--format=custom", "-f", "/tmp/hm-full.dump"]);
    execFileSync("docker", ["cp", "supabase_db_housemedia-crm:/tmp/hm-full.dump", join(dir, "full.dump")]);
    execFileSync("docker", ["exec", "supabase_db_housemedia-crm", "rm", "-f", "/tmp/hm-full.dump"]);
  } else {
    // The connection string reaches the container through its environment (-e NAME, value inherited), never as an
    // argument, so it does not appear in process lists or logs.
    execFileSync("docker", ["run", "--rm", "-e", "SUPABASE_DB_URL", "-v", `${dir}:/backup`, "--entrypoint", "sh", image,
      "-c", 'pg_dump "$SUPABASE_DB_URL" --format=custom --no-owner -f /backup/full.dump'],
      { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env } });
  }

  // 4. Manifest: rows per table counted from the dump itself, file hashes, migration history in the dump.
  const rows = {};
  let table = null;
  for (const line of readFileSync(join(dir, "data.sql"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^COPY "([^"]+)"\."([^"]+)" /);
    if (m) { table = `${m[1]}.${m[2]}`; rows[table] = 0; continue; }
    if (line === "\\.") { table = null; continue; }
    if (table) rows[table] += 1;
  }
  const files = Object.fromEntries(["data.sql", "schema.sql", "history.sql", "full.dump"].map((f) => [f, { bytes: statSync(join(dir, f)).size, sha256: sha256(join(dir, f)) }]));
  const history = readFileSync(join(dir, "history.sql"), "utf8").split(/\r?\n/);
  const start = history.findIndex((l) => /^COPY "supabase_migrations"\."schema_migrations" /.test(l));
  const databaseMigrations = start < 0 ? [] : history.slice(start + 1, history.indexOf("\\.", start)).map((l) => l.split("\t")[0]).sort();
  const repositoryMigrations = readdirSync(join(ROOT, "supabase", "migrations")).filter((f) => f.endsWith(".sql")).map((f) => f.slice(0, 14));
  const manifest = {
    created_at: new Date().toISOString(),
    source: local ? "supabase-local" : "SUPABASE_DB_URL (not recorded)",
    supabase_cli: npx(["supabase", "--version"]).trim().split("\n")[0],
    // Restore with the repository version whose supabase/migrations equals database_migrations.
    database_migrations: databaseMigrations,
    repository_migrations: repositoryMigrations,
    database_matches_repository: databaseMigrations.join(",") === repositoryMigrations.join(","),
    rows,
    files,
  };
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));

  const required = ["auth.users", "public.profiles", "public.user_roles", "public.leads", "public.follow_ups"];
  const missing = required.filter((t) => rows[t] === undefined);
  if (missing.length) throw new Error(`the data dump lacks ${missing.join(", ")}`);
  if (databaseMigrations.length === 0) throw new Error("the migration history could not be read from the database");
  console.log(`backup written: ${basename(dir)} — ${Object.keys(rows).length} tables, ${Object.values(rows).reduce((a, b) => a + b, 0)} rows`);
  console.log(`  database migrations: ${databaseMigrations.length} (latest ${databaseMigrations.at(-1)})${manifest.database_matches_repository ? ", same as this repository" : " — DIFFERENT from this repository: restore with the matching repository version"}`);
  for (const [f, { bytes }] of Object.entries(files)) console.log(`  ${f}: ${(bytes / 1024).toFixed(0)} KB`);

  // 5. Retention: keep the newest `keep` backups in this folder.
  const all = readdirSync(out).filter((d) => /^housemedia-\d{8}T\d{6}Z$/.test(d)).sort();
  for (const old of all.slice(0, Math.max(0, all.length - keep))) {
    rmSync(join(out, old), { recursive: true, force: true });
    console.log(`  removed old backup ${old} (keeping ${keep})`);
  }
  console.log("next: npm run backup:verify -- <folder>/full.dump   and, monthly, npm run backup:drill -- --data <folder>/data.sql");
} catch (error) {
  rmSync(dir, { recursive: true, force: true });
  console.error(`backup FAILED (partial files removed): ${redact(error.stderr ?? error.message).split("\n").filter(Boolean).slice(-2).join(" | ")}`);
  process.exit(1);
}
if (!existsSync(join(dir, "manifest.json"))) process.exit(1);
