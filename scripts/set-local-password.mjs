// Sets the password of an existing account in Supabase LOCAL, typed at a hidden prompt, then proves it works.
//
//   npm run local:set-password                       (defaults to owner.local@example.com)
//   npm run local:set-password -- someone@example.com
//
// Refuses to run unless the Supabase API is on localhost. The password is never echoed, logged or written
// to disk. It changes only the password: status and roles are untouched (the database decides access).
// After the change it signs in with the new password against the same local Auth API, and, if the app is
// running on http://localhost:3000, through the app's own login form, so "Done" means login really works.

import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { askHidden } from "./lib/hidden-prompt.mjs";

const email = (process.argv[2] ?? "owner.local@example.com").trim().toLowerCase();
const APP = process.env.E2E_BASE_URL ?? "http://localhost:3000";

const status = JSON.parse(
  execFileSync("npx", ["--no-install", "supabase", "status", "-o", "json"], {
    encoding: "utf8",
    shell: process.platform === "win32",
    stdio: ["ignore", "pipe", "ignore"],
  }),
);
if (!["127.0.0.1", "localhost"].includes(new URL(status.API_URL).hostname)) {
  console.error("Refusing to run: Supabase API is not local.");
  process.exit(1);
}
if (!process.stdin.isTTY) {
  console.error("Run this in an interactive terminal (the password is typed at a hidden prompt).");
  process.exit(1);
}

const admin = createClient(status.API_URL, status.SECRET_KEY ?? status.SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
}).auth.admin;

const { data: list, error: listError } = await admin.listUsers({ perPage: 1000 });
if (listError) {
  console.error("Could not read local users.");
  process.exit(1);
}
const user = list.users.find((u) => u.email?.toLowerCase() === email);
if (!user) {
  console.error(`No local account for ${email}.`);
  process.exit(1);
}

console.log(`Setting a new LOCAL password for ${email} (Supabase Local at ${status.API_URL}).`);
console.log("Rules: at least 10 characters, with upper- and lower-case letters and a number.");
const password = await askHidden("New password: ");
const confirm = await askHidden("Repeat password: ");
if (password !== confirm) {
  console.error("The passwords do not match. Nothing was changed.");
  process.exit(1);
}
if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{10,72}$/.test(password)) {
  console.error("The password does not meet the rules. Nothing was changed.");
  process.exit(1);
}

const { error } = await admin.updateUserById(user.id, { password });
if (error) {
  console.error(`Password not changed (${error.code ?? error.status}).`);
  process.exit(1);
}
console.log("Password updated.");

// 1. The same local Auth API the app uses, with the publishable key (what the app's server sends).
const client = createClient(status.API_URL, status.PUBLISHABLE_KEY ?? status.ANON_KEY, { auth: { persistSession: false } });
const { error: signInError } = await client.auth.signInWithPassword({ email, password });
if (signInError) {
  console.error(`Verification FAILED: Supabase Local rejected the new password (${signInError.code ?? signInError.status}).`);
  process.exit(1);
}
await client.auth.signOut();
console.log(`Verified: sign-in with the new password works against ${status.API_URL}.`);

// 2. The app's own login form, if the app is running.
let appUp = false;
try {
  appUp = (await fetch(`${APP}/en/login`, { redirect: "manual" })).status === 200;
} catch {
  appUp = false;
}
if (!appUp) {
  console.log(`The app is not running at ${APP}; start it with "npm run start:local" or "npm run dev:local", then sign in.`);
} else {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(`${APP}/en/login`);
    await page.fill("#email", email);
    await page.fill("#password", password);
    await page.click("button[type=submit]");
    await page.waitForURL((url) => !url.pathname.endsWith("/login"), { timeout: 15000 }).catch(() => {});
    const landed = new URL(page.url()).pathname;
    if (landed.endsWith("/login")) {
      console.error(`Verification FAILED: the app at ${APP} did not accept the new password.`);
      console.error("The app may be running against a different Supabase instance; restart it with \"npm run start:local\".");
      process.exitCode = 1;
    } else {
      console.log(`Verified: the app at ${APP} accepted the new password (landed on ${landed}).`);
      const signOut = page.getByRole("button", { name: /Sign out|تسجيل الخروج/ }).first();
      if (await signOut.count()) await signOut.click().catch(() => {});
    }
  } finally {
    await browser.close();
  }
}
if (!process.exitCode) console.log(`Done. Sign in at ${APP}/en/login as ${email}.`);
console.log("Note: `npm run test:e2e:app` never changes this password; it asks for it instead.");
