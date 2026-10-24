// Public Supabase settings. Both are safe to ship to the browser: access is enforced by Row Level Security.
// Literal `process.env.NEXT_PUBLIC_*` reads are required so Next.js can inline them into client bundles.
// Never add a secret / service-role key here — it must not use the NEXT_PUBLIC_ prefix.
export function getSupabaseEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !publishableKey) {
    throw new Error(
      "Missing Supabase environment variables. Copy .env.example to .env.local and set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.",
    );
  }

  return { url, publishableKey };
}
