const TICKET_PATH = /\/t\/[^/?#\s]+/g;
const URL_SUFFIX = /((?:https?:\/)?\/[^\s?#]*)[?#]\S*/g;

const CONVEX_SERVER_ERROR =
  /(\[CONVEX [AMQ]\([^)\s]+\)\](?: \[Request ID: [^\]]+\])? Server Error)[\s\S]*/g;

/** A URL or path that starts a word, unlike a slash inside an email address. */
const WORD_URL_SUFFIX = /(^|[\s"'(<])((?:https?:\/)?\/[^\s?#]*)[?#]\S*/g;

/**
 * A run of the characters RFC 5322 allows in an unquoted local part, with the domain when it is an
 * email address. Matching the other runs too means a long text is scanned once.
 */
const EMAIL_OR_WORD = /[^\s@"<>()[\],:;\\]+(@[\p{L}\p{M}\p{N}_-]+(?:\.[\p{L}\p{M}\p{N}_-]+)+)?/gu;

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
    .replaceAll(WORD_URL_SUFFIX, "$1$2")
    .replaceAll(EMAIL_OR_WORD, (word: string, domain?: string) =>
      domain === undefined ? word : "[email]",
    )
    .replaceAll(URL_SUFFIX, "$1")
    .replaceAll(TICKET_PATH, "/t/:token");
}
