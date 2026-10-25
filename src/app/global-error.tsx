"use client";

// Last-resort error page (an error in the root layout itself). It replaces the whole document, so it cannot use the
// app's translations or styles: plain bilingual text and inline styles only.
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0, padding: "4rem 1rem", textAlign: "center", color: "#0f172a" }}>
        <title>HouseMedia CRM</title>
        <h1 style={{ fontSize: "1.5rem" }}>Something went wrong</h1>
        <p style={{ color: "#64748b" }}>The page could not be loaded. Please try again in a moment.</p>
        <p dir="rtl" lang="ar" style={{ color: "#64748b" }}>تعذر تحميل الصفحة. يرجى المحاولة مرة أخرى بعد قليل.</p>
        <button type="button" onClick={() => retry()}
          style={{ marginTop: "1rem", padding: "0.5rem 1rem", borderRadius: "0.5rem", border: 0, background: "#0f766e", color: "white", fontSize: "0.875rem" }}>
          Try again · إعادة المحاولة
        </button>
      </body>
    </html>
  );
}
