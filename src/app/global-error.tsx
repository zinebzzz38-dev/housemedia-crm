"use client";

// Last-resort error page (an error in the root layout itself). It replaces the whole document, so it cannot use the
// app's translations, styles or theme script: plain bilingual text, its own small stylesheet, and the system theme.
const css = `
  body { font-family: system-ui, sans-serif; margin: 0; padding: 4rem 1rem; text-align: center; background: #f8fafc; color: #0f172a; }
  p { color: #475569; }
  button { margin-top: 1rem; padding: 0.5rem 1rem; border-radius: 0.5rem; border: 0; background: #157567; color: #fff; font-size: 0.875rem; cursor: pointer; }
  button:focus-visible { outline: 2px solid #157567; outline-offset: 2px; }
  @media (prefers-color-scheme: dark) {
    body { background: #0b1220; color: #f1f4f8; }
    p { color: #a0abbe; }
    button { background: #3db8a6; color: #04211d; }
    button:focus-visible { outline-color: #3db8a6; }
  }
`;

export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <title>HouseMedia CRM</title>
        <style>{css}</style>
        <h1 style={{ fontSize: "1.5rem" }}>Something went wrong</h1>
        <p>The page could not be loaded. Please try again in a moment.</p>
        <p dir="rtl" lang="ar">تعذر تحميل الصفحة. يرجى المحاولة مرة أخرى بعد قليل.</p>
        <button type="button" onClick={() => retry()}>
          Try again · إعادة المحاولة
        </button>
      </body>
    </html>
  );
}
