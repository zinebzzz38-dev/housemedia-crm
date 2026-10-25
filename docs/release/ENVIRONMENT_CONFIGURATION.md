# Environment configuration

What the HouseMedia CRM needs from its environment, where each value comes from, and how to check it. No real
values appear in this repository; never paste one into a file that is committed, a ticket or a chat.

## 1. Application variables

The application reads exactly three variables (verified with a search of `src/` and `scripts/`):

| Variable | Exposure | Needed by | Where to find it | If missing |
|---|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | **Public** (shipped to the browser) | Build **and** run time | Supabase Dashboard → Project Settings → Data API → Project URL (`https://<ref>.supabase.co`) | Every page answers **503 "the server is not configured"** (the proxy fails closed); server code throws a clear error |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | **Public** | Build **and** run time | Dashboard → Project Settings → API Keys → *Publishable key* (`sb_publishable_…`; the legacy *anon* key also works) | Same as above |
| `SUPABASE_SECRET_KEY` | **Server-only — secret** | Run time, server only | Dashboard → Project Settings → API Keys → *Secret key* (`sb_secret_…`) | Sign-in and all CRM work keep working; **sending an invitation fails** with "invitation email unavailable" and the invitation is revoked |

Rules:

* `NEXT_PUBLIC_*` values are **inlined into the JavaScript at build time**. Set them in the build environment, and
  rebuild after changing them. They are safe to expose: every read and write is checked by Row Level Security.
* The secret key bypasses Row Level Security in Supabase. It is used in one place only
  (`src/lib/supabase/admin.ts`, marked `server-only`) to send invitation emails. **Never** give it a `NEXT_PUBLIC_`
  prefix, never put it in browser code, logs or screenshots. A scan of the production build's browser bundles
  (`.next/static`) found no secret key, service-role key or JWT secret.
* `.env*` files are git-ignored (only `.env.example`, which has no values, is committed). Git history contains no
  keys, tokens or the remote project's host name (checked for this release).

Test-only variables (never needed in production): `E2E_BASE_URL` (default `http://localhost:3000`) and
`E2E_BROWSER_CHANNEL` (`msedge` or `chrome`).

### Local development

`npm run dev:local`, `build:local` and `start:local` read the URL and keys of **Supabase Local** from
`supabase status` and pass them as process variables, overriding `.env.local`. They refuse to run unless the API is on
`localhost`. **`.env.local` in this working copy points at the remote project** — plain `npm run dev` / `build` /
`start` would use it. Use the `:local` scripts for all local work.

## 2. Hosting requirements

The repository contains no hosting configuration (no Vercel, Docker or CI files). The recommended host (Vercel Pro) and
the reasons are in `STAGING_LAUNCH_PLAN.md` §1.
Any host that runs a Next.js 16 Node.js server works:

* Node.js **20.9 or newer** (Next.js 16 requirement, declared in `package.json` `engines`; developed and tested on Node 24); `npm ci && npm run build`, then `npm start`.
* **HTTPS** with a fixed public domain (the security headers include HSTS, which browsers apply only over HTTPS).
* If a proxy or CDN sits in front, it must pass the real host in `Host` or `X-Forwarded-Host` and the scheme in
  `X-Forwarded-Proto`. Invitation links are built from these headers (and then checked by Supabase against the
  redirect allow-list in §3).
* Set the three variables from §1 in the host's secret/environment settings, with the secret key marked as secret
  and available only to the server runtime.

## 3. Supabase project settings (Dashboard)

`supabase/config.toml` only configures Supabase **Local**. The hosted project must be configured by hand to match.
Each line is a remote change for the responsible operator; none of it was done by this release work.

| Setting | Dashboard location | Required value |
|---|---|---|
| Site URL | Authentication → URL Configuration | `https://<your domain>` (no trailing slash). The password-reset email builds its link from it. |
| Redirect URLs | Authentication → URL Configuration | Exactly `https://<your domain>/en/auth/**` and `https://<your domain>/ar/auth/**`. No wildcards on other domains: this allow-list is what stops a forged host header from redirecting an invitation. |
| Allow new users to sign up | Authentication → Sign In / Providers | **Off** (accounts are created only by invitation; matches `enable_signup = false`). |
| Email provider: confirm email | Authentication → Sign In / Providers → Email | **On** |
| Secure password change / email change confirmation | Authentication → Sign In / Providers → Email | **On** (matches `secure_password_change`, `double_confirm_changes`) |
| Password requirements | Authentication → Sign In / Providers → Email | Minimum length **10**, *lowercase, uppercase letters and digits* (the app enforces the same rule) |
| Email OTP / link expiry | Authentication → Sign In / Providers → Email | **3600** seconds (links expire after one hour, as the reset page says) |
| Invite email template | Authentication → Emails → Templates → *Invite user* | Subject *"You have been invited to HouseMedia CRM"*, body = `supabase/templates/invite.html` (uses `{{ .RedirectTo }}`) |
| Reset password template | Authentication → Emails → Templates → *Reset password* | Subject *"Reset your HouseMedia CRM password"*, body = `supabase/templates/recovery.html` (uses `{{ .SiteURL }}`) |
| SMTP | Authentication → Emails → SMTP Settings | **Custom SMTP** for a real sending domain. The built-in sender is only meant for testing, is heavily rate-limited and does not deliver to arbitrary addresses. |
| Data API exposed schemas | Project Settings → Data API | `public` (and `graphql_public` if present). **Never** expose `private`. |
| JWT expiry | Project Settings → JWT / Auth | 3600 seconds (default) |

Validation after configuring (see the runbook's smoke tests): an invitation arrives and its link opens
`/en/auth/confirm`; "Forgot your password?" sends an email whose link opens `/en/auth/confirm` on **your** domain;
`https://<your domain>/en` without a session redirects to `/en/login`; response headers include
`Content-Security-Policy: frame-ancestors 'none'` and `X-Frame-Options: DENY`.
