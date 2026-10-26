"use client";

import { Check, Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { THEME_PREFERENCES, THEME_STORAGE_KEY, type ThemePreference } from "@/lib/theme";

// One small store for the whole page: every control reads it, so the header menu and the Settings options always
// agree. The server snapshot is "system" (the server cannot know the choice); the attribute on <html> was already set
// by the inline script, so nothing visible changes during hydration.

const listeners = new Set<() => void>();
const media = () => window.matchMedia("(prefers-color-scheme: dark)");

function readPreference(): ThemePreference {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return value === "light" || value === "dark" || value === "system" ? value : "system";
  } catch {
    return "system";
  }
}

function applyTheme(preference: ThemePreference, animate: boolean) {
  const dark = preference === "dark" || (preference === "system" && media().matches);
  const root = document.documentElement;
  if (animate) root.classList.add("theme-switching");
  root.setAttribute("data-theme", dark ? "dark" : "light");
  if (animate) window.setTimeout(() => root.classList.remove("theme-switching"), 200);
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  // Another tab changed the preference, or the system theme changed while "system" is selected.
  const onStorage = (e: StorageEvent) => {
    if (e.key !== THEME_STORAGE_KEY) return;
    applyTheme(readPreference(), false);
    listeners.forEach((l) => l());
  };
  const onSystemChange = () => {
    if (readPreference() === "system") applyTheme("system", true);
  };
  window.addEventListener("storage", onStorage);
  const query = media();
  query.addEventListener("change", onSystemChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
    query.removeEventListener("change", onSystemChange);
  };
}

export function setThemePreference(preference: ThemePreference) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Storage blocked: the choice still applies to this page.
  }
  applyTheme(preference, true);
  listeners.forEach((l) => l());
}

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribe, readPreference, () => "system");
}

const ICONS: Record<ThemePreference, LucideIcon> = { light: Sun, dark: Moon, system: Monitor };

/** The three choices as a native radio group: arrow keys, Space and screen readers work as usual. */
export function ThemeOptions({ layout = "list" }: { layout?: "list" | "cards" }) {
  const t = useTranslations("Theme");
  const preference = useThemePreference();
  const name = useId();

  return (
    <fieldset>
      <legend className="sr-only">{t("label")}</legend>
      <div className={layout === "cards" ? "grid grid-cols-3 gap-2" : "space-y-0.5"}>
        {THEME_PREFERENCES.map((value) => {
          const Icon = ICONS[value];
          const checked = preference === value;
          return (
            <label
              key={value}
              className={`flex cursor-pointer items-center rounded-lg text-sm font-medium transition-colors has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-brand-600 ${
                layout === "cards"
                  ? `flex-col gap-1.5 border px-3 py-2.5 ${checked ? "border-brand-600 bg-brand-50 text-brand-700" : "border-slate-200 bg-surface text-slate-700 hover:bg-slate-50"}`
                  : `gap-2.5 px-2.5 py-2 ${checked ? "bg-brand-50 text-brand-700" : "text-slate-700 hover:bg-slate-100"}`
              }`}
            >
              <input
                type="radio"
                name={name}
                value={value}
                checked={checked}
                onChange={() => setThemePreference(value)}
                className="sr-only"
              />
              <Icon aria-hidden className="size-4 shrink-0" />
              <span className={layout === "list" ? "flex-1" : undefined}>{t(value)}</span>
              {layout === "list" && checked && <Check aria-hidden className="size-4 shrink-0" />}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Header button with a small panel of the three choices. The icon follows the theme in CSS, so it never mismatches. */
export function ThemeMenu() {
  const t = useTranslations("Theme");
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  // Safety net: pages Next.js renders on the client (e.g. a 404 streamed after an error shell) never run the inline
  // <head> script, and React resets <html>'s attributes when it mounts. This menu is in every header, so restore the
  // theme after React's commit and before the browser paints.
  useLayoutEffect(() => {
    if (!document.documentElement.hasAttribute("data-theme")) applyTheme(readPreference(), false);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    // Move focus to the selected choice so keyboard users can change it straight away.
    root.current?.querySelector<HTMLInputElement>("input:checked")?.focus();
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={t("label")}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        className="inline-flex size-9 items-center justify-center rounded-lg border border-slate-200 bg-surface text-slate-600 shadow-xs transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
      >
        <Sun aria-hidden className="size-4 dark:hidden" />
        <Moon aria-hidden className="hidden size-4 dark:block" />
      </button>
      {open && (
        <div
          id={panelId}
          className="absolute end-0 top-full z-40 mt-2 w-48 rounded-xl border border-slate-200 bg-surface p-1.5 shadow-lg"
        >
          <p className="px-2.5 pt-1 pb-1.5 text-xs font-medium text-slate-500">{t("label")}</p>
          <ThemeOptions />
        </div>
      )}
    </div>
  );
}
