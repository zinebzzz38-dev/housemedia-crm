import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  locales: ["en", "ar"],
  defaultLocale: "en",
  // English is always the default. Ignore the browser's Accept-Language header
  // so Arabic is only shown when a user explicitly chooses it.
  localeDetection: false,
});

export type Locale = (typeof routing.locales)[number];

export function getDirection(locale: Locale): "ltr" | "rtl" {
  return locale === "ar" ? "rtl" : "ltr";
}
