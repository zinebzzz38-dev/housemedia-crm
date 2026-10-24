import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { headers } from "next/headers";
import { locale as rootLocale } from "next/root-params";
import { APP_TIME_ZONE } from "@/lib/time";
import { routing } from "./routing";

// Root params are not available inside Server Actions; there the locale is taken from the page that
// submitted the action (the Referer path, e.g. /ar/leads/...), falling back to the default locale.
async function currentLocale(): Promise<string | undefined> {
  try {
    return await rootLocale();
  } catch {
    const referer = (await headers()).get("referer");
    if (!referer) return undefined;
    try {
      return new URL(referer).pathname.split("/")[1];
    } catch {
      return undefined;
    }
  }
}

export default getRequestConfig(async ({ locale }) => {
  // An explicit locale (e.g. getTranslations({ locale })) wins; otherwise use the [locale] URL segment.
  const requested = locale ?? (await currentLocale());
  const resolved = hasLocale(routing.locales, requested)
    ? requested
    : routing.defaultLocale;

  return {
    locale: resolved,
    // Dates and times are shown in the team's time zone, on the server and in the browser alike.
    timeZone: APP_TIME_ZONE,
    messages: (await import(`../../messages/${resolved}.json`)).default,
  };
});
