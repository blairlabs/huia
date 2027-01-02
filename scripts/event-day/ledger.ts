import { Clock, Effect } from "effect";
import type { EventKey } from "./cast.ts";

/** How a person's attempt to register for an event ended, as they would tell it. */
export type Outcome =
  | "registered"
  | "joined the waitlist"
  | "gave up after being told to wait"
  | "cancelled at payment"
  | "let the payment expire"
  | "left the payment page open"
  | "stopped by an error";

/** Why a person or helper was turned away. Each cause has one meaning, whatever the wording on screen. */
export type RefusalCause =
  | "event is full"
  | "event is busy"
  | "too many people registering at once"
  | "too many codes from this network"
  | "too many codes across Huia"
  | "too many sign-ins from this network"
  | "asked for another code too soon"
  | "wrong verification code"
  | "verification code expired"
  | "already registered"
  | "a spot opened meanwhile"
  | "discount code not recognised"
  | "registrations are closed"
  | "a question needs an answer"
  | "payment already in progress"
  | "Stripe is not answering"
  | "capacity below the people registered"
  | "ticket for another event"
  | "ticket QR code expired"
  | "ticket QR code unreadable"
  | "ticket suspended"
  | "ticket void"
  | "ticket deleted"
  | "check-in session changed"
  | "no access to the dashboard";

/** Parts of the day that a run must reach. Without them its rules would hold only because nothing happened. */
export const MOMENTS = [
  "a discount code ran out in a rush",
  "several people paid for the last seats at once",
  "the price rose while someone was paying",
  "registrations closed while someone was paying",
  "people corrected their details with the payment page open",
  "a phone reloaded the page while waiting for the code",
  "someone lost their connection while sending the form",
  "someone lost their connection on the way to the payment page",
  "someone lost their connection while joining the waitlist",
  "someone lost their connection while asking for their ticket again",
  "a helper lost the network while undoing a check-in",
  "the organiser imported a list during the rush",
  "the organiser deleted an event while people were paying",
  "a question was added while someone filled in the form",
  "one person signed up for two events in a row",
  "people left the payment page and came back",
  "a real browser registered while the crowd was registering",
  "a real browser paid for a ticket",
  "someone took a freed spot at the fair",
  "someone took a freed spot at the dinner",
  "someone cancelled at payment",
  "a payment expired and gave its seat back",
  "a payment webhook arrived late",
  "a payment webhook arrived twice",
  "a discount code halved the price",
  "a discount code made the dinner free",
  "a made-up discount code was refused",
  "the organiser exported the participants during the rush",
  "a helper undid a check-in and found the person by name",
  "a helper's access was removed in the middle of their shift",
  "one ticket was scanned at two doors at once",
  "a real browser scanned a ticket with its camera",
  "a real browser scanned a ticket while it was offline",
  "a helper reloaded the page after a scan made offline",
  "a disputed ticket was refused as suspended, then void",
  "a deleted, an expired and another event's ticket were refused",
  "someone whose ticket email bounced registered for another event",
  "the last seat went while someone was filling in the form",
  "two organisers edited the same person",
  "two helpers used one tablet in turn",
  "people registered at the door while an email went out",
  "the organiser imported their own export",
  "someone in New York read about an event that is on today",
] as const;

/** One of `MOMENTS`. */
export type Moment = (typeof MOMENTS)[number];

/** What a helper's screen said after a scan. */
export type ScanResult =
  | { readonly kind: "checked in" }
  | { readonly kind: "already checked in" }
  | { readonly kind: "refused"; readonly message: string };

/** One scan at the door. `expected` lists the results that would be right for this ticket at this moment. */
export type Scan = {
  readonly event: EventKey;
  /** Session the helper was checking in, or `null` for an event with one session. */
  readonly session: string | null;
  readonly accessToken: string | null;
  readonly helper: string;
  readonly expected: readonly (ScanResult["kind"] | RefusalCause)[];
  readonly result: ScanResult;
};

/** A registration someone was told they have. */
export type HeldTicket = {
  readonly event: EventKey;
  readonly email: string;
  readonly accessToken: string;
  readonly name: string;
  /** What they answered to each question, by its label. */
  readonly answers: Readonly<Record<string, string>>;
  /** What the organiser's prices say they should have paid, or `null` when no payment was due. */
  readonly paidCents: number | null;
};

/** A moment when a full event got a free seat while people were on its waitlist. */
export type Opening = {
  readonly event: EventKey;
  readonly at: number;
  /** How the seat was freed, such as "a deleted registration". */
  readonly how: string;
  readonly waiting: readonly string[];
};

/** Someone who did what a refusal said, waited that long and was refused again. */
type WaitInVain = {
  readonly event: EventKey;
  readonly who: string;
  readonly message: string;
  readonly waits: number;
  readonly gaveUp: boolean;
};

/** Someone who was told to wait before they could get a verification code. */
type ToldToWait = {
  readonly event: EventKey;
  readonly email: string;
  readonly message: string;
};

/** The simulation's own account of the day, written only from what people saw and did. */
export type Ledger = {
  readonly startedAt: number;
  readonly outcomes: Map<string, { readonly event: EventKey; readonly outcome: Outcome }>;
  readonly tickets: HeldTicket[];
  /** Emails asked to be sent again, by someone who had already registered. */
  readonly resends: { readonly event: EventKey; readonly email: string }[];
  /** Every "you're on the waitlist" answer, in the order people received them, with when they asked to join. */
  readonly waitlisted: { readonly event: EventKey; readonly email: string; readonly at: number }[];
  readonly payments: {
    readonly event: EventKey;
    readonly email: string;
    readonly sessionId: string;
    readonly cents: number;
  }[];
  readonly openings: Opening[];
  /** The first time each person was told to wait, which shows what became of the people a limit turned away. */
  readonly toldToWait: ToldToWait[];
  readonly waitsInVain: WaitInVain[];
  /** Payments people backed out of with the payment page's Cancel link. */
  readonly cancelledPayments: { readonly sessionId: string; readonly email: string }[];
  /** Tickets whose payment the bank took back, by access token. */
  readonly lostPayments: Set<string>;
  /** Times the simulation stepped around a limit a real person would have met, by what it did. */
  readonly workarounds: Map<string, number>;
  /** Events created and deleted again inside one scene, which no other rule looks at. */
  readonly passingEvents: string[];
  /** Addresses that no longer take mail, which Huia rightly stops writing to. */
  readonly bounced: Set<string>;
  /** Registrations the organiser deleted. */
  readonly removed: HeldTicket[];
  readonly campaigns: {
    readonly event: EventKey;
    readonly subject: string;
    /** Who should get it, and what their own copy should say. */
    readonly copies: readonly { readonly to: string; readonly text: string }[];
    /** People who registered while it was being sent, who may get it once or not at all. */
    readonly late?: readonly string[];
  }[];
  /** Emails an organiser scheduled for one person, and when each was due. */
  readonly scheduledCampaigns: {
    readonly subject: string;
    readonly dueAt: number;
    readonly to: string;
  }[];
  readonly scans: Scan[];
  /** Check-ins a helper took back. */
  readonly undone: { readonly accessToken: string | null; readonly session: string | null }[];
  /** The `MOMENTS` this run has reached. */
  readonly reached: Set<Moment>;
  readonly refusals: {
    readonly step: string;
    readonly message: string;
    readonly cause: RefusalCause | null;
  }[];
  /** Times a real browser was told to slow down, and times its page said so. */
  readonly browserRefusals: { sent: number; shown: number };
  /** Things that must never happen: page errors, unhandled failures and requests to the internet. */
  readonly problems: string[];
  readonly timings: Map<string, number[]>;
  readonly timeline: { readonly at: number; readonly text: string }[];
};

/** Starts an empty ledger. */
export function newLedger(startedAt: number): Ledger {
  return {
    startedAt,
    outcomes: new Map(),
    tickets: [],
    resends: [],
    waitlisted: [],
    payments: [],
    openings: [],
    toldToWait: [],
    waitsInVain: [],
    cancelledPayments: [],
    lostPayments: new Set(),
    workarounds: new Map(),
    passingEvents: [],
    bounced: new Set(),
    removed: [],
    campaigns: [],
    scheduledCampaigns: [],
    scans: [],
    undone: [],
    reached: new Set(),
    refusals: [],
    browserRefusals: { sent: 0, shown: 0 },
    problems: [],
    timings: new Map(),
    timeline: [],
  };
}

const CAUSES: readonly (readonly [RegExp, RefusalCause])[] = [
  [/^Too many submissions for this event\. Please try again in a minute\.$/, "event is busy"],
  [/^Lots of people are registering right now, .+$/, "too many people registering at once"],
  [/^We're very busy right now, .+$/, "too many people registering at once"],
  [
    /^Too many codes were requested from your network\. Wait .+ and try again\.$/,
    "too many codes from this network",
  ],
  [
    /^Too many codes are being sent right now\. Try again in a few minutes\.$/,
    "too many codes across Huia",
  ],
  [/^Wait .+ before requesting another code$/, "asked for another code too soon"],
  [/^A spot is available\. Register now\.$/, "a spot opened meanwhile"],
  [/^That verification code is not correct$/, "wrong verification code"],
  [
    /^That verification code has expired(?: or was already used)?\. Send a new code\.$/,
    "verification code expired",
  ],
  [/^This discount code is invalid or can't be used$/, "discount code not recognised"],
  [/^Registration is closed for this event\b/, "registrations are closed"],
  [/^.+ is required$/, "a question needs an answer"],
  [/^Stripe could not open this checkout\. Try again, .+$/, "Stripe is not answering"],
  [/^We could not confirm with Stripe .+ Try again shortly\.$/, "Stripe is not answering"],
  [/^A checkout for this email is already in progress\. .+$/, "payment already in progress"],
  [
    /^Capacity can't be lower than the \d+ people already registered or checking out\. .+$/,
    "capacity below the people registered",
  ],
  [/^Ticket is for another event$/, "ticket for another event"],
  [/^Ticket QR code has expired$/, "ticket QR code expired"],
  [/^Invalid ticket QR code$/, "ticket QR code unreadable"],
  [/^Ticket suspended: .+$/, "ticket suspended"],
  [/^Ticket void: .+$/, "ticket void"],
  [/^Ticket not found$/, "ticket deleted"],
  [/^You do not have access to this organisation$/, "no access to the dashboard"],
  [/^The active check-in session is now ".+$/, "check-in session changed"],
];

/** Reads the cause from the words someone was shown, or `null` when the message explains nothing the simulation knows. */
export function causeOf(message: string): RefusalCause | null {
  return CAUSES.find(([pattern]) => pattern.test(message))?.[1] ?? null;
}

/** Adds a line to the timeline that is printed when the run fails. */
export function note(ledger: Ledger, text: string): Effect.Effect<void> {
  return Effect.map(Clock.currentTimeMillis, (at) => {
    ledger.timeline.push({ at, text });
  });
}

/** Records how long `effect` took as one more run of `step`, whether it succeeded or failed. */
export function timed(ledger: Ledger, step: string) {
  return <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    Effect.flatMap(Clock.currentTimeMillis, (startedAt) =>
      Effect.ensuring(
        effect,
        Effect.map(Clock.currentTimeMillis, (endedAt) => {
          ledger.timings.set(step, [...(ledger.timings.get(step) ?? []), endedAt - startedAt]);
        }),
      ),
    );
}

/** Tickets people still hold for `event`: every one they were given, less those the organiser deleted. */
export function heldTickets(ledger: Ledger, event: EventKey): HeldTicket[] {
  const removed = new Set(ledger.removed.map(({ accessToken }) => accessToken));

  return ledger.tickets.filter(
    (ticket) => ticket.event === event && !removed.has(ticket.accessToken),
  );
}

/** Email addresses on the waitlist of `event`, by what people were told: they joined and have no ticket. */
export function waitingFor(ledger: Ledger, event: EventKey): string[] {
  const served = new Set(heldTickets(ledger, event).map(({ email }) => email));

  return [
    ...new Set(
      ledger.waitlisted.flatMap((entry) =>
        entry.event === event && !served.has(entry.email) ? [entry.email] : [],
      ),
    ),
  ];
}

/**
 * People waiting at `event` whom the next freed seat should email: the app emails a waitlist entry once, and joining again after that email queues it for the next seat.
 *
 * `offers` are the "a spot has opened" emails for `event` so far.
 */
export function queuedFor(
  ledger: Ledger,
  event: EventKey,
  offers: readonly { readonly to: string; readonly at: number }[],
): string[] {
  return waitingFor(ledger, event).filter((email) => {
    const joined = Math.max(
      ...ledger.waitlisted.flatMap((entry) =>
        entry.event === event && entry.email === email ? [entry.at] : [],
      ),
    );

    const told = Math.max(
      Number.NEGATIVE_INFINITY,
      ...offers.flatMap(({ to, at }) => (to === email ? [at] : [])),
    );

    return joined > told;
  });
}

/** Records that the simulation stepped around a limit, so that the summary can say so. */
export function workAround(ledger: Ledger, how: string): void {
  ledger.workarounds.set(how, (ledger.workarounds.get(how) ?? 0) + 1);
}
