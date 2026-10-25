// Test accounts for end-to-end and API tests on Supabase LOCAL only.
//
// Accounts are named e2e-<name>@example.com and are created through the local Auth admin API, then activated and
// given roles through a trusted local SQL session (the database owner — the same mechanism the documented
// first-admin bootstrap uses). Their passwords are random and reset on every run; nothing is printed or saved.
// The real local admin (owner.local@example.com) is never touched.

import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const DB_CONTAINER = "supabase_db_housemedia-crm";

export function localStatus() {
  const status = JSON.parse(
    execFileSync("npx", ["--no-install", "supabase", "status", "-o", "json"], {
      encoding: "utf8",
      shell: process.platform === "win32",
      stdio: ["ignore", "pipe", "ignore"],
    }),
  );
  if (!["127.0.0.1", "localhost"].includes(new URL(status.API_URL).hostname)) {
    throw new Error("Refusing to run: Supabase API is not local");
  }
  return status;
}

/** Trusted SQL on the LOCAL database container (database owner, no JWT). */
export function localSql(query) {
  return execFileSync(
    "docker",
    ["exec", "-i", DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-X", "-At", "-q", "-v", "ON_ERROR_STOP=1"],
    { input: query, encoding: "utf8" },
  ).trim();
}

export const lit = (value) => `'${String(value).replaceAll("'", "''")}'`;

export function authAdmin(status) {
  return createClient(status.API_URL, status.SECRET_KEY ?? status.SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).auth.admin;
}

/**
 * Ensures an active e2e account with exactly the given extra roles (every account also has "member").
 * Returns { id, email, password } with a fresh random password.
 */
export async function ensureTestAccount(status, email, roles = []) {
  if (!/^e2e-[a-z0-9-]+@example\.com$/.test(email)) throw new Error(`not an e2e test account: ${email}`);
  const admin = authAdmin(status);
  const password = `E2e-${randomUUID()}A1`;

  let id = localSql(`select id from auth.users where email = ${lit(email)}`);
  if (id) {
    const { error } = await admin.updateUserById(id, { password });
    if (error) throw new Error(`could not reset ${email}: ${error.code ?? error.status}`);
  } else {
    const { data, error } = await admin.createUser({ email, password, email_confirm: true });
    if (error) throw new Error(`could not create ${email}: ${error.code ?? error.status}`);
    id = data.user.id;
  }

  const wanted = ["member", ...roles];
  localSql(`
    update public.profiles set status = 'active', full_name = ${lit(`E2E ${email.slice(4, email.indexOf("@"))}`)}
    where id = ${lit(id)};
    insert into public.user_roles (user_id, role)
    select ${lit(id)}, r::public.app_role from unnest(array[${wanted.map(lit).join(",")}]) r
    on conflict do nothing;
    delete from public.user_roles
    where user_id = ${lit(id)} and role::text <> all (array[${wanted.map(lit).join(",")}]);`);
  return { id, email, password };
}

/** A signed-in supabase-js client for a test account (real GoTrue + PostgREST). */
export async function signedInClient(status, account) {
  const client = createClient(status.API_URL, status.PUBLISHABLE_KEY ?? status.ANON_KEY, { auth: { persistSession: false } });
  const { error } = await client.auth.signInWithPassword({ email: account.email, password: account.password });
  if (error) throw new Error(`sign-in failed for ${account.email}: ${error.code}`);
  return client;
}
