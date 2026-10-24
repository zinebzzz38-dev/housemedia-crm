// Runs a Next.js command against Supabase LOCAL, whatever .env.local contains.
//
//   npm run dev:local        (next dev)
//   npm run build:local      (next build)
//   npm run start:local      (next start)
//
// The URL and keys come from `supabase status` and are passed only as process environment variables, which
// take precedence over .env files. Nothing is written to disk and no value is printed. Refuses to run unless
// the API URL is on localhost.

import { execFileSync, spawn } from "node:child_process";

const command = process.argv.slice(2);
if (command.length === 0) {
  console.error("usage: node scripts/with-local-supabase.mjs <next args...>");
  process.exit(2);
}

let status;
try {
  status = JSON.parse(
    execFileSync("npx", ["--no-install", "supabase", "status", "-o", "json"], {
      encoding: "utf8",
      shell: process.platform === "win32",
      stdio: ["ignore", "pipe", "ignore"],
    }),
  );
} catch {
  console.error("Supabase Local is not running. Start it with: npx supabase start");
  process.exit(1);
}

const api = new URL(status.API_URL);
if (!["127.0.0.1", "localhost"].includes(api.hostname)) {
  console.error(`Refusing to run: Supabase API is not local (${api.hostname}).`);
  process.exit(1);
}

const env = {
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY ?? status.ANON_KEY,
  // Server-only (no NEXT_PUBLIC_ prefix): used to send invitation emails through the Auth admin API.
  SUPABASE_SECRET_KEY: status.SECRET_KEY ?? status.SERVICE_ROLE_KEY,
};

console.log(`Using Supabase Local at ${status.API_URL} (Studio ${status.STUDIO_URL}, emails at ${status.MAILPIT_URL ?? status.INBUCKET_URL}).`);
const child = spawn("npx", ["--no-install", "next", ...command], {
  env,
  stdio: "inherit",
  shell: process.platform === "win32",
});
child.on("exit", (code) => process.exit(code ?? 1));
