/** Headers on every answer Huia's web server gives, on Bun and on Cloudflare, so that no other site can frame a page. */
export const SECURITY_HEADERS = {
  "Content-Security-Policy": "frame-ancestors 'none'",
  "X-Frame-Options": "DENY",
} as const;

/** Path that reports whether the web server is up, without asking Convex. */
export const HEALTH_PATH = "/health";

/** Answers `HEALTH_PATH` with plain-text `"ok"`. */
export function answerHealthCheck(): Response {
  return new Response("ok");
}
