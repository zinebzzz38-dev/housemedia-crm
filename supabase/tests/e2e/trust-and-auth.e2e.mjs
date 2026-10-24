// HouseMedia CRM — end-to-end checks against the real LOCAL Supabase services (PostgREST, GoTrue, pg-meta).
//
//   node supabase/tests/e2e/trust-and-auth.e2e.mjs
//
// Refuses to run unless the API is on localhost. Keys are read from `supabase status` and never printed.
// Fixtures (a temporary probe function in `public`, test auth users and their profiles) are committed
// because they go through real services, and are always removed in `finally`. It never creates admins,
// invitations or a bootstrap record: those are permanent by design.

import { execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";

const DB_CONTAINER = "supabase_db_housemedia-crm";

const status = JSON.parse(
  execFileSync("npx", ["--no-install", "supabase", "status", "-o", "json"], {
    encoding: "utf8",
    shell: true,
    stdio: ["ignore", "pipe", "ignore"],
  }),
);
const api = new URL(status.API_URL);
if (!["127.0.0.1", "localhost"].includes(api.hostname)) {
  throw new Error(`Refusing to run: API_URL is not local (${api.hostname})`);
}

const sql = (query) =>
  execFileSync(
    "docker",
    ["exec", "-i", DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-X", "-At", "-q", "-v", "ON_ERROR_STOP=1"],
    { input: query, encoding: "utf8" },
  ).trim();

const literal = (value) => `'${String(value).replaceAll("'", "''")}'`;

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

async function request(path, { key, token, method = "GET", body } = {}) {
  const response = await fetch(new URL(path, api), {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${token ?? key}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: response.status, json };
}

// A user access token signed with the LOCAL JWT secret, for when password sign-in is unavailable.
function signLocalJwt(claims) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ ...claims, iat: now, exp: now + 300 })}`;
  const signature = createHmac("sha256", status.JWT_SECRET).update(unsigned).digest("base64url");
  return `${unsigned}.${signature}`;
}

const PROBE = "zz_e2e_trust_probe";
const createdUsers = [];

async function callProbe(key, token) {
  // PostgREST reloads its schema cache asynchronously after DDL.
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const result = await request(`/rest/v1/rpc/${PROBE}`, { key, token, method: "POST", body: {} });
    if (result.status !== 404) return result;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("probe function never appeared in the PostgREST schema cache");
}

async function createUser(email, confirmed) {
  // Meets the project's password policy (lower, upper, digit).
  const password = `Pw1-${randomUUID()}`;
  const result = await request("/auth/v1/admin/users", {
    key: status.SERVICE_ROLE_KEY,
    method: "POST",
    body: { email, password, email_confirm: confirmed },
  });
  if (result.json?.id) createdUsers.push(result.json.id);
  return { ...result, password };
}

try {
  // A SECURITY DEFINER function reached by an API request: inside it current_user is the owner (postgres).
  // It reports how is_trusted_session() and the session_user allow-list judge the request, before and after
  // the request's JWT claims are cleared (which a careless definer function could do).
  sql(`
    create function public.${PROBE}()
    returns jsonb
    language plpgsql
    security definer
    set search_path = ''
    as $$
    declare
      result jsonb;
    begin
      result := jsonb_build_object(
        'session_user', session_user::text,
        'request_role', current_setting('role'),
        'definer_current_user', current_user::text,
        'trusted', private.is_trusted_session());
      perform set_config('request.jwt.claims', '', true);
      perform set_config('request.jwt.claim.role', '', true);
      return result || jsonb_build_object(
        'trusted_after_clearing_claims', private.is_trusted_session(),
        'allowlist_after_clearing_claims',
          session_user in ('postgres', 'supabase_auth_admin')
          and current_user not in ('anon', 'authenticated', 'service_role')
          and private.request_jwt_role() is null);
    end;
    $$;
    grant execute on function public.${PROBE}() to anon, authenticated, service_role;
    notify pgrst, 'reload schema';
  `);

  // ---- GoTrue (connects as supabase_auth_admin) -------------------------------------------------------
  const tag = randomUUID().slice(0, 8);
  const email = `e2e-${tag}@example.com`;
  const created = await createUser(email, true);
  check(created.status === 200 && created.json?.id, "A1 GoTrue admin API creates a user (auth triggers run on its connection)",
    { status: created.status, error: created.json?.msg ?? created.json?.error_code });
  const userId = created.json?.id;
  if (!userId) throw new Error("cannot continue without a test user");

  const profile = sql(`select status || '|' || coalesce(email, '') from public.profiles where id = ${literal(userId)}`);
  check(profile === `pending|${email}`, "A2 the profile is created pending with the auth email", profile);
  const roles = sql(`select string_agg(role::text, ',') from public.user_roles where user_id = ${literal(userId)}`);
  check(roles === "member", "A3 the member role is inserted (role guard treated GoTrue's connection as trusted)", roles);

  const session = await request("/auth/v1/token?grant_type=password", {
    key: status.ANON_KEY,
    method: "POST",
    body: { email, password: created.password },
  });
  let accessToken = session.json?.access_token;
  if (session.json?.error_code === "email_provider_disabled") {
    // config.toml [auth.email] enable_signup = false disables the email provider, sign-in included.
    console.log("# skip A4: email/password sign-in is disabled by config.toml ([auth.email] enable_signup = false)");
    accessToken = signLocalJwt({ sub: userId, role: "authenticated", aud: "authenticated" });
  } else {
    check(session.status === 200 && accessToken, "A4 the user can sign in and gets a JWT", session.status);
  }

  const newEmail = `e2e-${tag}-changed@example.com`;
  const changed = await request(`/auth/v1/admin/users/${userId}`, {
    key: status.SERVICE_ROLE_KEY,
    method: "PUT",
    body: { email: newEmail, email_confirm: true },
  });
  const syncedEmail = sql(`select email from public.profiles where id = ${literal(userId)}`);
  check(changed.status === 200 && syncedEmail === newEmail, "A5 an email change through GoTrue is copied to the profile", { status: changed.status, syncedEmail });

  const unconfirmed = await createUser(`e2e-${tag}-unconfirmed@example.com`, false);
  const unconfirmedId = unconfirmed.json?.id;
  const confirm = await request(`/auth/v1/admin/users/${unconfirmedId}`, {
    key: status.SERVICE_ROLE_KEY,
    method: "PUT",
    body: { email_confirm: true },
  });
  const afterConfirm = sql(`
    select p.status || '|' || (u.email_confirmed_at is not null)
    from public.profiles p join auth.users u on u.id = p.id
    where p.id = ${literal(unconfirmedId)}`);
  check(
    confirm.status === 200 && afterConfirm === "pending|true",
    "A6 confirming an email through GoTrue runs the confirmation trigger; with no invitation the account stays pending",
    { status: confirm.status, afterConfirm },
  );

  // ---- PostgREST (connects as authenticator) ----------------------------------------------------------
  const callers = [
    ["anon key", status.ANON_KEY, undefined, "anon"],
    ["publishable key", status.PUBLISHABLE_KEY, undefined, "anon"],
    ["signed-in user", status.ANON_KEY, accessToken, "authenticated"],
    ["service_role key", status.SERVICE_ROLE_KEY, undefined, "service_role"],
    ["secret key", status.SECRET_KEY, undefined, "service_role"],
  ];
  for (const [label, key, token, role] of callers) {
    if (!key) continue;
    const { status: code, json } = await callProbe(key, token);
    check(code === 200 && json?.session_user === "authenticator" && json?.request_role === role,
      `P ${label}: the request logs in as authenticator and runs as ${role}`, { code, json });
    check(json?.trusted === false, `P ${label}: untrusted inside a SECURITY DEFINER function`, json);
    check(json?.allowlist_after_clearing_claims === false,
      `P ${label}: the session_user allow-list keeps it untrusted even with its JWT claims cleared`, json);
    check(json?.trusted_after_clearing_claims === false,
      `P ${label}: is_trusted_session() keeps it untrusted even with its JWT claims cleared`, json);
  }

  // ---- pg-meta (Studio's SQL editor; connects as postgres) -------------------------------------------
  const editor = await request("/pg/query", {
    key: status.SERVICE_ROLE_KEY,
    method: "POST",
    body: { query: "select session_user::text as login, private.is_trusted_session() as trusted" },
  });
  if (editor.status === 200 && Array.isArray(editor.json)) {
    check(editor.json[0]?.login === "postgres" && editor.json[0]?.trusted === true,
      "S1 Studio's SQL editor (pg-meta) logs in as postgres and is trusted (bootstrap workflow preserved)", editor.json);
  } else {
    console.log(`# skip S1: pg-meta not reachable through the API gateway (HTTP ${editor.status})`);
  }
} finally {
  // ---- Cleanup ---------------------------------------------------------------------------------------
  try {
    sql(`drop function if exists public.${PROBE}(); notify pgrst, 'reload schema';`);
  } catch (error) {
    console.log(`# cleanup: could not drop probe function: ${error.message}`);
  }
  for (const id of createdUsers) {
    try {
      // Trusted session: accounts may be deleted here (never through the API).
      sql(`delete from public.profiles where id = ${literal(id)}`);
      const removed = await request(`/auth/v1/admin/users/${id}`, { key: status.SERVICE_ROLE_KEY, method: "DELETE" });
      if (removed.status !== 200) console.log(`# cleanup: GoTrue delete returned ${removed.status} for a test user`);
    } catch (error) {
      console.log(`# cleanup: could not remove a test user: ${error.message}`);
    }
  }
  const leftovers = createdUsers.length
    ? sql(`select count(*) from auth.users where id in (${createdUsers.map(literal).join(",")})`)
    : "0";
  const probeLeft = sql(`select count(*) from pg_proc where proname = '${PROBE}'`);
  check(leftovers === "0" && probeLeft === "0", "Z cleanup removed every test user and the probe function", { leftovers, probeLeft });
  console.log(`1..${count}`);
  if (failed) {
    console.log(`# failed ${failed} of ${count}`);
    process.exitCode = 1;
  }
}
