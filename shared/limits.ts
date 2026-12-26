/** General row cap for bounded lists; capped-list helpers read one extra row to detect truncation. */
export const LIST_LIMIT = 500;

/** Page size requested by the Organisation page and maximum accepted by the public Events query. */
export const PUBLIC_EVENT_PAGE_SIZE = 12;

/** Excerpt length in UTF-16 code units after flattening rich text and collapsing whitespace, before the ellipsis. */
export const PUBLIC_EVENT_EXCERPT_MAX_CHARS = 140;

/** Minimum paid ticket price in whole cents; Checkout treats a smaller positive amount as free. */
export const MIN_CHARGE_CENTS = 50;

/** Limit on untrimmed Waitlist confirmation input; missing or whitespace-only text displays the trigger's default. */
export const WAITLIST_CONFIRMATION_TEXT_MAX_CHARS = 500;

/** Limit on the trimmed Location name. Changing the name clears the old pin unless new coordinates are supplied. */
export const EVENT_LOCATION_MAX_CHARS = 200;

/** Minimum query length to search for a Location: the form trims, and the server also collapses whitespace. */
export const PLACE_QUERY_MIN_CHARS = 2;

/** Server-side character cap for a Location search query after trimming and collapsing whitespace. */
export const PLACE_QUERY_MAX_CHARS = 200;

/** Maximum Location results after putting the Organisation's country first (NZ if unset or unsupported). */
export const PLACE_RESULT_LIMIT = 6;

/** Photon request limit and candidate cap before ranking; deduplication uses display label and coordinates rounded to four decimals. */
export const PLACE_CANDIDATE_LIMIT = 10;

/** Maximum ranked matches exposed by MCP's `set_event_location`, including the chosen match. */
export const PLACE_ALTERNATIVES_LIMIT = 3;

/** Character cap applied when truncating a geocoder result's assembled display label. */
export const PLACE_LABEL_MAX_CHARS = 200;

/** Byte cap for publishing an Event image: one original or the sum of all responsive files, including the primary. */
export const EVENT_IMAGE_MAX_BYTES = 4 * 1024 * 1024;

/** Byte cap for each Organisation icon or uploaded user avatar; does not apply to identity-provider picture URLs. */
export const ICON_MAX_BYTES = 512 * 1024;

/** Byte cap for the Organisation's logo, separate from its icon. */
export const LOGO_MAX_BYTES = 4 * 1024 * 1024;

/** Byte cap per Sponsor logo on a Badge Template, not across all its logos. */
export const SPONSOR_LOGO_MAX_BYTES = 4 * 1024 * 1024;

/** Maximum Campaign scheduling lead time from validation, in milliseconds (365 days). */
export const MAX_CAMPAIGN_SCHEDULE_AHEAD_MS = 365 * 24 * 60 * 60 * 1000;

/** Minimum milliseconds between confirmation resend reservations for the same Event and email. */
export const CONFIRMATION_RESEND_COOLDOWN_MS = 10 * 60 * 1000;

/** Rolling resend lookback in milliseconds; a reservation exactly this old still counts. */
export const CONFIRMATION_RESEND_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Maximum resend reservations per Event and email within `CONFIRMATION_RESEND_WINDOW_MS`, not successful deliveries. */
export const CONFIRMATION_RESEND_DAILY_LIMIT = 5;

/** Newest-first row budget per Checkout lookup before filtering. Older matches may be missed; this is not the live-attempt cap. */
export const CHECKOUT_ATTEMPTS_READ_LIMIT = 100;

/**
 * Maximum completed Checkout rows read for the revenue summary of an Event with no stored total. A
 * separate byte limit can shorten the read; the summary flags when it only covers part of the result.
 */
export const REVENUE_CHECKOUT_READ_LIMIT = 2_000;

/**
 * Maximum completed Checkout rows read, once, to start an Event's stored revenue total. The same
 * byte limit applies; an Event past either limit never gets a stored total.
 */
export const REVENUE_START_READ_LIMIT = 10_000;

/** Stripe Checkout's custom message character budget, including the refund policy URL prefix. */
export const STRIPE_CUSTOM_TEXT_MAX_CHARS = 1200;

/** Text prepended to the refund policy URL in Stripe Checkout, including the trailing space. */
export const REFUND_POLICY_CUSTOM_TEXT_PREFIX = "Refund policy: ";

/** Character cap on all normalised policy URLs, leaving room for the Stripe refund policy prefix. */
export const POLICY_URL_MAX_CHARS =
  STRIPE_CUSTOM_TEXT_MAX_CHARS - REFUND_POLICY_CUSTOM_TEXT_PREFIX.length;

/** Character cap on a normalised Organisation link URL; email links use separate address validation. */
export const ORGANIZATION_LINK_MAX_CHARS = 500;

/** Milliseconds a pending Checkout without a Stripe session stays classified as attaching; expiry alone does not block late attachment. */
export const SESSION_ATTACH_LEASE_MS = 5 * 60 * 1000;

/** Delay in milliseconds before the scheduled mutation stops exposing the Ticket link through Checkout status; issued links are not revoked. */
export const TICKET_HANDOFF_WINDOW_MS = 60 * 60 * 1000;

/** Largest finite Event Capacity in Participants; a stored value of zero means unlimited. */
export const MAX_EVENT_CAPACITY = 100_000;

/** Maximum active Participant Fields per Event; archived fields count only towards the total cap. */
export const MAX_PARTICIPANT_FIELDS = 50;

/** Maximum Participant Fields per Event, including all archived fields, even those without answers. */
export const MAX_PARTICIPANT_FIELDS_TOTAL = 200;

/** Character cap for a Participant Field's question label after trimming. */
export const PARTICIPANT_FIELD_LABEL_MAX_CHARS = 100;

/** Maximum selectable options per Participant Field, excluding removed options. */
export const MAX_PARTICIPANT_FIELD_OPTIONS = 50;

/** Maximum options per Participant Field, including removed options retained for existing answers. */
export const MAX_PARTICIPANT_FIELD_OPTIONS_TOTAL = 200;

/** Select option label length limit after trimming; blank labels are dropped before the length check. */
export const PARTICIPANT_FIELD_OPTION_MAX_CHARS = 100;

/** Limit on the trimmed name submitted in a profile edit; does not apply to identity-provider names. */
export const USER_NAME_MAX_CHARS = 80;

/** Character cap for a trimmed name on a Registration or Waitlist Entry, not a user profile name. */
export const PERSON_NAME_MAX_CHARS = 200;

/** Per-answer character cap for text and select labels; phone answers use phone validation. */
export const PARTICIPANT_ANSWER_MAX_CHARS = 2000;

/** Combined UTF-16 validation budget for answers on one Registration. Later option relabelling does not recheck it. */
export const PARTICIPANT_ANSWERS_TOTAL_MAX_CHARS = 5000;

/** Cap on the sum of UTF-16 code units in `.text` properties of the public description tree, not its serialised rich text. */
export const PUBLIC_DESCRIPTION_MAX_CHARS = 500;

/** Character cap for a Campaign's subject after trimming. */
export const CAMPAIGN_SUBJECT_MAX_CHARS = 200;

/** UTF-16 budget for Campaign body text contents, including whitespace but excluding markup, link targets and structural breaks. */
export const CAMPAIGN_BODY_MAX_CHARS = 10_000;

/** Character cap for a Notification's optional display label after trimming. */
export const NOTIFICATION_LABEL_MAX_CHARS = 80;

/** Maximum Organisation links across all platforms, excluding the separately stored policy links. */
export const ORGANIZATION_LINK_LIMIT = 50;

/** Maximum Check-in sessions stored per Event, including the initial session and any being deleted. */
export const MAX_CHECK_IN_SESSIONS = 20;

/** Maximum Check-in session name length in Unicode code points after trimming. */
export const CHECK_IN_SESSION_NAME_MAX_CHARS = 80;

/** Maximum UTF-16 length of a whole address passed to the shared email validator, not an SMTP byte limit. */
export const EMAIL_MAX_CHARS = 254;

/** Maximum length of an untrimmed select option ID, which uses ASCII letters, digits, underscores and hyphens. */
export const PARTICIPANT_FIELD_OPTION_ID_MAX_CHARS = 64;

/** Default exact-count threshold for eligible entries neither queued nor notified; above it, use the Event's full Waitlist count. */
export const WAITLIST_EMAIL_COUNT_LIMIT = 500;

/** Default threshold for scanning global email suppressions; above it, count Registrations without subtracting suppressions. */
export const CAMPAIGN_SUPPRESSION_COUNT_LIMIT = 500;

/**
 * Default budget for counting an Event's Registrations across all suppressed addresses.
 * If exceeded, the Campaign audience estimate uses the full Registration count.
 */
export const CAMPAIGN_SUPPRESSED_REGISTRATION_COUNT_LIMIT = 20;
