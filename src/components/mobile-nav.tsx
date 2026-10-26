"use client";

import { Menu, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { SidebarNav } from "./sidebar-nav";

export function MobileNav({ brand }: { brand: React.ReactNode }) {
  const t = useTranslations("Nav");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <div className="lg:hidden">
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("openMenu")}
        aria-expanded={open}
        className="-ms-1.5 rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
      >
        <Menu aria-hidden className="size-6" />
      </button>

      {/* Portal to <body>: the sticky header uses backdrop-blur, which makes it the containing block of fixed
          children, so an in-place overlay would be trapped inside the 64 px header. */}
      {open && createPortal(
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={t("label")}>
          <div
            className="absolute inset-0 bg-backdrop"
            onClick={() => setOpen(false)}
          />
          {/* "start-0" puts the drawer on the left in English and on the right in Arabic. */}
          <div className="absolute inset-y-0 start-0 flex w-72 max-w-[85%] flex-col bg-surface shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
              {brand}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={t("closeMenu")}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X aria-hidden className="size-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3">
              <SidebarNav onNavigate={() => setOpen(false)} />
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
