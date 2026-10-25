import { createServerClient } from "@supabase/ssr";
import createMiddleware from "next-intl/middleware";
import { type NextRequest, NextResponse } from "next/server";
import { routing } from "./i18n/routing";

const handleI18nRouting = createMiddleware(routing);

// Pages that work without a session. Everything else under /<locale> requires one.
const PUBLIC_PATHS = ["/login", "/forgot-password", "/auth/confirm"];

// Pages a signed-in account that is not active (pending, deactivated, or without a profile) may still open:
// the account status page, and setting a password (an owner finishing an invite before the bootstrap).
const INACTIVE_ALLOWED_PATHS = ["/account", "/auth/set-password"];

function matches(paths: string[], path: string) {
  return paths.some((p) => path === p || path.startsWith(`${p}/`));
}

// 1. next-intl adds the locale prefix ("/leads" -> "/en/leads").
// 2. The Supabase session is refreshed and the new cookies are written to the response.
// 3. Redirects before anything renders: no session -> login; a session whose account is not active ->
//    the account status page (an existing session keeps working at the Auth level after deactivation,
//    so the account status is read on every request). Every page and Server Action checks again on the
//    server (src/lib/auth.ts), and the database enforces access with RLS.
export default async function proxy(request: NextRequest) {
  const response = handleI18nRouting(request);
  if (response.headers.has("location")) return response;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  // Fail closed: without its configuration the app cannot check sessions, so it serves nothing.
  if (!url || !key) {
    console.error("Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY; see docs/release/ENVIRONMENT_CONFIGURATION.md");
    return new NextResponse("Service unavailable: the server is not configured.", { status: 503 });
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  const signedIn = Boolean(userId);

  // Server Action requests (POSTs carrying a Next-Action header) are not redirected here: Next's client
  // cannot follow a proxy redirect for an action, so a stale form would silently do nothing. Every action
  // authorizes itself first (requireActiveUser -> redirect to login or the account page) and RLS applies.
  if (request.method === "POST" && request.headers.has("next-action")) return response;

  const [, locale = routing.defaultLocale, ...rest] = request.nextUrl.pathname.split("/");
  const path = `/${rest.join("/")}`;

  const redirectTo = (target: string) => {
    const redirect = NextResponse.redirect(new URL(target, request.url));
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    return redirect;
  };

  if (!signedIn) {
    if (matches(PUBLIC_PATHS, path)) return response;
    const next = path === "/" ? "" : `?next=${encodeURIComponent(path + request.nextUrl.search)}`;
    return redirectTo(`/${locale}/login${next}`);
  }

  // The caller's own profile is always readable under RLS. No profile counts as not active.
  if (path === "/auth/confirm") return response;
  const { data: profile } = await supabase.from("profiles").select("status").eq("id", userId!).maybeSingle();
  const active = profile?.status === "active";

  if (active) {
    // Nothing to see on the status page or the sign-in page once active.
    if (path === "/login" || path === "/account") return redirectTo(`/${locale}`);
    return response;
  }
  if (matches(INACTIVE_ALLOWED_PATHS, path)) return response;
  return redirectTo(`/${locale}/account`);
}

export const config = {
  // Skip Next.js internals, API routes and static files (anything with a dot).
  matcher: "/((?!api|_next|_vercel|.*\\..*).*)",
};
