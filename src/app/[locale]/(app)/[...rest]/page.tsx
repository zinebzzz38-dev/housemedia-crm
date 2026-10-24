import { notFound } from "next/navigation";

// Catches unknown paths under a locale (e.g. /en/unknown) so they render
// the translated [locale]/not-found.tsx inside the app shell.
export default function CatchAllPage() {
  notFound();
}
