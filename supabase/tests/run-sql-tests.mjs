// Runs every supabase/tests/database/*.test.sql (pgTAP, rollback-only) on a fresh THROWAWAY database with all
// migrations applied, so results never depend on, or change, the data in Supabase Local.
//
//   node supabase/tests/run-sql-tests.mjs [file-filter]

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { startScratchDb } from "./lib/scratch-db.mjs";

const dir = join(import.meta.dirname, "database");
const filter = process.argv[2] ?? "";
const files = readdirSync(dir).filter((f) => f.endsWith(".test.sql") && f.includes(filter)).sort();

const scratch = await startScratchDb();
console.log(`# scratch container ${scratch.name}: applied ${scratch.migrations} migrations`);
let failedFiles = 0;
try {
  for (const file of files) {
    // `\ir _helpers.sql` is inlined (psql reads the script from stdin, so relative includes can't resolve).
    const script = readFileSync(join(dir, file), "utf8").replace(/^\\ir _helpers\.sql$/m, () =>
      readFileSync(join(dir, "_helpers.sql"), "utf8"),
    );
    const result = await scratch.session(file, script, ["-At"]);
    const lines = result.stdout.split(/\r?\n/);
    const passed = lines.filter((l) => l.startsWith("ok ")).length;
    const failures = lines.filter((l, i) => l.startsWith("not ok") || (l.startsWith("#") && lines[i - 1]?.startsWith("not ok")));
    const plan = lines.find((l) => /^1\.\.\d+$/.test(l)) ?? "no plan";
    const failed = lines.filter((l) => l.startsWith("not ok")).length;
    const ok = result.ok && failed === 0 && plan !== "no plan";
    if (!ok) failedFiles += 1;
    console.log(`${ok ? "PASS" : "FAIL"} ${file}: ${passed} passed, ${failed} failed (${plan})`);
    for (const line of failures) console.log(`  ${line}`);
    if (!result.ok) console.log(`  ${result.stderr.split(/\r?\n/).slice(-3).join("\n  ")}`);
  }
} finally {
  console.log(scratch.stop() ? "# scratch container removed" : "# WARNING: scratch container still present");
}
if (failedFiles) process.exitCode = 1;
