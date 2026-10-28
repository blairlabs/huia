// Upper bound for organiser-facing list queries, so a query never scans an
// unbounded table. These lists are bounded per parent in practice, so the cap is
// comfortably above real sizes. Queries page through toCappedList
// (convex/lib/cappedList.ts) so the UI can say when a list was cut short.
export const LIST_LIMIT = 500;

// Events per page on an Organisation's public page. Also the most banner URLs
// one page view resolves, so a page view stays proportional to what it shows.
export const PUBLIC_EVENT_PAGE_SIZE = 12;

// Characters of a public Event's description shown on its card. The excerpt is
// computed server-side so the card never receives the rich-text document.
export const PUBLIC_EVENT_EXCERPT_MAX_CHARS = 140;

// Stripe rejects charges below a per-currency minimum (~NZD $0.50). A ticket
// price or post-discount amount in the open interval (0, MIN) cannot be
// collected, so we forbid it at the source (pricing) and treat it as free at
// checkout (a near-total discount).
export const MIN_CHARGE_CENTS = 50;

// Plain-text cap for the organiser-authored message shown after joining a
// waitlist. Matches the org public description cap.
export const WAITLIST_CONFIRMATION_TEXT_MAX_CHARS = 500;

// Cap for an Event's free-text location label, which is shown beside its map pin.
export const EVENT_LOCATION_MAX_CHARS = 200;

// How far ahead an organiser may schedule a campaign email.
export const MAX_CAMPAIGN_SCHEDULE_AHEAD_MS = 365 * 24 * 60 * 60 * 1000;

// Newest checkout attempts read when looking for a submission's or an email's
// earlier attempts. Real use is a handful; the cap bounds a flood of attempts.
// Any older pending attempt is expired by the sweep instead.
export const CHECKOUT_ATTEMPTS_READ_LIMIT = 100;

// Sanity bound for an Event's Capacity. Large enough for any real gathering,
// small enough that a typo (an extra digit) is rejected rather than sold.
export const MAX_EVENT_CAPACITY = 100_000;
