const TICKET_PATH = /\/t\/[^/?#\s]+/g;
const URL_SUFFIX = /((?:https?:\/)?\/[^\s?#]*)[?#]\S*/g;

const CONVEX_SERVER_ERROR =
  /(\[CONVEX [AMQ]\([^)\s]+\)\](?: \[Request ID: [^\]]+\])? Server Error)[\s\S]*/g;

/**
 * An email address, whose local part is every character RFC 5322 allows without quotes. The
 * lookbehind starts a match only where such a run starts, so a long run is scanned once.
 */
const EMAIL =
  /(?<![^\s@"<>()[\],:;\\])[^\s@"<>()[\],:;\\]+@[\p{L}\p{M}\p{N}_-]+(?:\.[\p{L}\p{M}\p{N}_-]+)+/gu;

/** Strips query strings and hash fragments from `url` and masks Ticket paths (`/t/:token`). */
export function scrubUrl(url: string): string {
  const end = url.search(/[?#]/);
  const path = end === -1 ? url : url.slice(0, end);

  return path.replaceAll(TICKET_PATH, "/t/:token");
}

/** Redacts Convex server error stack trailers, URL query/hash suffixes, Ticket tokens, and email addresses from error text. */
export function scrubText(text: string): string {
  return text
    .replaceAll(CONVEX_SERVER_ERROR, "$1")
    .replaceAll(URL_SUFFIX, "$1")
    .replaceAll(TICKET_PATH, "/t/:token")
    .replaceAll(EMAIL, "[email]");
}
