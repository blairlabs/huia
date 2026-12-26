/**
 * Most emails per Campaign hand-off mutation. Each email makes one nested call to the email transport, and on a heavily loaded local backend a mutation making 100 of them timed out ("too many system operations") after 15 s, while 20 took up to 8 s; 10 keeps several times that headroom.
 */
export const HAND_OFF_MAX_EMAILS = 10;

/**
 * Most HTML bytes per Campaign hand-off mutation. The email transport stores each email's HTML, so this bounds a hand-off's writes well under Convex's 16 MiB transaction limit and keeps its bursts under a deployment's write-rate limit, which rejected back-to-back 4 MiB hand-offs on a local backend.
 */
export const HAND_OFF_HTML_BYTES = 1024 * 1024;

/** Collects rendered emails into hand-off chunks as they are rendered. */
type HandOffChunker<Email> = {
  /** Adds `email`, first closing and returning the open chunk if `email` would take it past a limit. */
  add: (email: Email) => Email[] | null;
  /** Closes and returns the open chunk, or `null` when it is empty. */
  close: () => Email[] | null;
};

/**
 * Groups rendered Campaign emails into hand-off chunks of at most `maxEmails` emails and `htmlBytes` bytes of HTML, so a sender holds at most one chunk at a time.
 *
 * A chunk exactly at a limit stays whole. An email over the byte limit by itself gets a chunk of its own.
 */
export function handOffChunker<Email extends { html: string }>({
  maxEmails = HAND_OFF_MAX_EMAILS,
  htmlBytes = HAND_OFF_HTML_BYTES,
}: { maxEmails?: number; htmlBytes?: number } = {}): HandOffChunker<Email> {
  const encoder = new TextEncoder();
  let chunk: Email[] = [];
  let chunkBytes = 0;

  function close(): Email[] | null {
    if (chunk.length === 0) return null;

    const closed = chunk;

    chunk = [];
    chunkBytes = 0;

    return closed;
  }

  return {
    add(email) {
      const bytes = encoder.encode(email.html).byteLength;
      const full = chunk.length >= maxEmails || chunkBytes + bytes > htmlBytes;
      const closed = full ? close() : null;

      chunk.push(email);
      chunkBytes += bytes;

      return closed;
    },
    close,
  };
}
