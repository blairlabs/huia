/** Escapes `&`, `<`, `>`, `"`, and `'` as HTML character entities. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Formats an integer minor-unit `amount` (cents) as an `en-NZ` currency string for `currency`. */
export function formatAmount(amount: number, currency: string): string {
  return new Intl.NumberFormat("en-NZ", { style: "currency", currency }).format(amount / 100);
}

const STYLES = `
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px;
    font: 15px/1.5 system-ui, -apple-system, sans-serif; color: #1a1f36; background: #f6f8fa; }
  main { width: 100%; max-width: 420px; background: #fff; border: 1px solid #e3e8ee;
    border-radius: 12px; padding: 28px; box-shadow: 0 2px 8px rgba(0,0,0,.04); }
  .badge { display: inline-block; font-size: 12px; font-weight: 600; color: #8a4b00;
    background: #fff4e0; border-radius: 999px; padding: 2px 10px; margin-bottom: 16px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .muted { color: #697386; font-size: 13px; margin: 0; }
  .row { display: flex; justify-content: space-between; gap: 16px; padding: 12px 0;
    border-bottom: 1px solid #f0f2f5; }
  .total { font-weight: 600; border-bottom: 0; }
  .actions { display: grid; gap: 8px; margin-top: 20px; }
  form { margin: 0; }
  button, .button { display: block; width: 100%; text-align: center; font: inherit;
    font-weight: 600; padding: 10px 14px; border-radius: 8px; cursor: pointer;
    text-decoration: none; border: 1px solid #d5dbe1; background: #fff; color: #1a1f36; }
  .primary { background: #635bff; border-color: #635bff; color: #fff; }
`;

/** Wraps `body` HTML in the Stripe emulator's test-mode document shell with the given `title`. */
export function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · Stripe emulator</title>
<style>${STYLES}</style>
</head>
<body><main><span class="badge">Stripe emulator · test mode</span>${body}</main></body>
</html>`;
}
