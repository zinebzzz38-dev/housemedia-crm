// Light / dark / system theme. The preference is personal and visual, so it is kept in this browser
// (localStorage), not in the database. <html data-theme="light|dark"> carries the resolved theme; the colours are
// CSS variables in src/app/globals.css.

export type ThemePreference = "light" | "dark" | "system";

export const THEME_PREFERENCES: ThemePreference[] = ["light", "dark", "system"];
export const THEME_STORAGE_KEY = "hm-theme";

// Inlined into <head> by the root layout and run before the first paint, so a page never flashes the wrong theme.
// Plain ES5, no dependencies; storage may be unavailable (private mode, blocked site data), which means "system".
export const themeInitScript = `(function(){var p;try{p=localStorage.getItem("${THEME_STORAGE_KEY}")}catch(e){}var d=p==="dark"||(p!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.setAttribute("data-theme",d?"dark":"light")})()`;
