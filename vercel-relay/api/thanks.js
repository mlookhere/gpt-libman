const RETURN_URL = "https://chatgpt.com/library?show_all_file_types=true";

export function GET() {
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light dark" />
  <title>Thanks for supporting GPT Library Manager</title>
  <style>
    :root { font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color-scheme: light dark; }
    body { min-height: 100vh; margin: 0; display: grid; place-items: center; background: Canvas; color: CanvasText; }
    main { width: min(520px, calc(100% - 40px)); text-align: center; }
    .mark { width: 48px; height: 48px; margin: 0 auto 18px; border: 1px solid color-mix(in srgb, CanvasText 20%, transparent); border-radius: 16px; display: grid; place-items: center; font-size: 24px; }
    h1 { margin: 0 0 10px; font-size: clamp(28px, 7vw, 42px); letter-spacing: -0.03em; }
    p { margin: 0 auto 18px; max-width: 46ch; line-height: 1.55; opacity: .72; }
    .note { font-size: 13px; opacity: .58; }
    a { display: inline-flex; min-height: 42px; padding: 0 18px; align-items: center; justify-content: center; border-radius: 10px; background: CanvasText; color: Canvas; text-decoration: none; font-weight: 650; }
  </style>
</head>
<body>
  <main>
    <div class="mark" aria-hidden="true">✓</div>
    <h1>That helped.</h1>
    <p>Your support helps keep GPT Library Manager free, fast, and actively maintained.</p>
    <p class="note">Bank payments can take longer to finish processing. Stripe will handle the rest securely.</p>
    <a href="${RETURN_URL}">Back to GPT Library Manager</a>
  </main>
</body>
</html>`;

  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY"
    }
  });
}
