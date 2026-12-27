import { RateLimiter, SECOND } from "@convex-dev/rate-limiter";
import { components } from "@/convex/_generated/api";
import type { MutationCtx } from "@/convex/_generated/server";

/** Ticket emails imports send per second, all imports together: half of Resend's default limit of 10 requests a second per team, so the rest is free for people registering meanwhile and for every other email. */
const IMPORT_EMAILS_PER_SECOND = 5;

const importEmails = new RateLimiter(components.rateLimiter, {
  importTicketEmails: {
    kind: "token bucket",
    rate: IMPORT_EMAILS_PER_SECOND,
    period: SECOND,
    capacity: 1,
  },
});

/**
 * Reserve the next `count` turns to send an imported Registration's ticket email, after those already reserved by earlier imports.
 *
 * Only imports take turns: a person who registers during one still gets their ticket email at once.
 *
 * @returns How long from now each email waits, in milliseconds, soonest first.
 */
export async function reserveImportEmailDelays(ctx: MutationCtx, count: number): Promise<number[]> {
  if (count === 0) return [];

  const { retryAfter } = await importEmails.limit(ctx, "importTicketEmails", {
    count,
    reserve: true,
  });

  const lastDelayMs = retryAfter ?? 0;

  return Array.from({ length: count }, (_, index) =>
    Math.max(0, lastDelayMs - ((count - 1 - index) * SECOND) / IMPORT_EMAILS_PER_SECOND),
  );
}
