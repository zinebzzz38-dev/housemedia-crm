"use client";

import { useTranslations } from "next-intl";
import { Suspense } from "react";
import { Link, usePathname } from "@/i18n/navigation";
import { isActivePath, salesSections } from "./nav-items";

// Section links shown above every Sales page (overview, leads, pipeline, follow-ups, ...). Like the sidebar, the
// pathname streams in on dynamic routes; nothing is shown until it is known.
export function SalesTabs() {
  return (
    <Suspense fallback={null}>
      <CurrentSalesTabs />
    </Suspense>
  );
}

function CurrentSalesTabs() {
  const pathname = usePathname();
  const t = useTranslations("Nav");
  if (!salesSections.some((s) => isActivePath(pathname, s.href))) return null;

  return (
    <nav aria-label={t("salesSections")} className="relative -mx-4 mb-6 overflow-x-auto border-b border-slate-200 px-4 sm:mx-0 sm:px-0">
      <ul className="flex min-w-max gap-1">
        {salesSections.map(({ href, labelKey, icon: Icon }) => {
          const active = isActivePath(pathname, href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
                  active ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-900"
                }`}
              >
                <Icon aria-hidden className="size-4" />
                {t(labelKey)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
