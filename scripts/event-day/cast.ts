import { randomFor } from "./random.ts";

/** Which of the day's three events something belongs to. */
export type EventKey = "fair" | "dinner" | "conference";

/** An event the organiser sets up before registrations open. */
export type EventPlan = {
  readonly key: EventKey;
  readonly name: string;
  readonly slug: string;
  /** Number of seats, or `null` for no limit. */
  readonly capacity: number | null;
  readonly priceCents: number;
  /** Check-in sessions in order, or none for an event people check in to once. The first keeps the name the app gives it. */
  readonly sessions: readonly string[];
};

/** What one person does differently from someone who fills in the form once and leaves. */
export type Habit =
  | "none"
  | "abandons"
  | "double-clicks"
  | "retries"
  | "reloads"
  | "mistypes-code"
  | "registers-twice";

/** What a person at the dinner does once Stripe asks for money. */
export type PaymentPlan =
  | "pays"
  | "cancels"
  | "expires"
  | "late-webhook"
  | "duplicate-webhook"
  | "free-code"
  | "wrong-code"
  | "half-price";

/** One virtual member of the public, with every choice made in advance. */
export type Person = {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly event: EventKey;
  readonly habit: Habit;
  readonly payment: PaymentPlan;
  /** Loopback address their requests come from; people on the venue's Wi-Fi share one. */
  readonly address: string;
  readonly arrivesAfterMs: number;
  readonly fillsFormForMs: number;
  /** How many times they wait as long as a refusal tells them and try again, before giving up. */
  readonly patience: number;
  /** How much longer than told each wait lasts, since nobody watches the clock. */
  readonly dawdlesMs: number;
  readonly comesBackAfterMs: number;
  readonly reachesDoorAfterMs: number;
  readonly noShow: boolean;
};

/** How many people take part, and how compressed the day is. */
export type Sizes = {
  readonly fairPeople: number;
  readonly fairSeats: number;
  readonly dinnerPeople: number;
  readonly dinnerSeats: number;
  readonly conferencePeople: number;
  readonly helpers: number;
  readonly cancellations: number;
  /** How long the first registrations take to pour in. */
  readonly swarmMs: number;
  /** How long the rush at the door lasts. */
  readonly doorsMs: number;
};

/** Named sizes: `small` for a quick check and `large` for a busy day. */
export const PROFILES = {
  small: {
    fairPeople: 54,
    fairSeats: 20,
    dinnerPeople: 14,
    dinnerSeats: 10,
    conferencePeople: 12,
    helpers: 3,
    cancellations: 3,
    swarmMs: 8_000,
    doorsMs: 6_000,
  },
  large: {
    fairPeople: 200,
    fairSeats: 100,
    dinnerPeople: 50,
    dinnerSeats: 36,
    conferencePeople: 50,
    helpers: 6,
    cancellations: 10,
    swarmMs: 60_000,
    doorsMs: 60_000,
  },
} as const satisfies Record<string, Sizes>;

/** Price of a dinner ticket before any discount. */
export const DINNER_PRICE_CENTS = 4_500;

/** Discount codes the organiser creates for the dinner. */
export const DISCOUNT_CODES = {
  half: { code: "EARLYBIRD50", percent: 50 },
  free: { code: "VOLUNTEER100", percent: 100 },
} as const;

const VENUE_WIFI = "127.77.0.1";

/** Share of people registering from the venue's Wi-Fi rather than their own connection. */
const ON_VENUE_WIFI = 0.25;

const FIRST_NAMES = ["Aroha", "Ben", "Chloe", "Dev", "Eru", "Fatima", "Grace", "Hemi", "Isla"];
const LAST_NAMES = ["Ngāta", "Walker", "O'Brien", "Okafor", "Tāne", "Müller", "Larsen, Jr", "Kim"];

/** Habits dealt out in turn, so that every one appears even in a small crowd. */
const HABITS: readonly Habit[] = [
  "none",
  "double-clicks",
  "none",
  "abandons",
  "mistypes-code",
  "none",
  "retries",
  "registers-twice",
  "none",
  "reloads",
];

/** Payment outcomes dealt out in turn, so that every one appears even in a small crowd. */
const PAYMENTS: readonly PaymentPlan[] = [
  "pays",
  "late-webhook",
  "duplicate-webhook",
  "half-price",
  "cancels",
  "expires",
  "free-code",
  "wrong-code",
];

const EARLY_DINER_MS = 2_000;
const DINER_DELAY_MS = 14_000;

/** What the dinner costs someone with this plan, worked out from the organiser's prices rather than from what the app charges. */
export function dinnerPriceFor(plan: PaymentPlan): number {
  if (plan === "half-price") return DINNER_PRICE_CENTS * (1 - DISCOUNT_CODES.half.percent / 100);

  return plan === "free-code" ? 0 : DINNER_PRICE_CENTS;
}

/** Plans the events the organiser creates. */
export function planEvents(sizes: Sizes): Record<EventKey, EventPlan> {
  return {
    fair: {
      key: "fair",
      name: "Autumn craft fair",
      slug: "autumn-craft-fair",
      capacity: sizes.fairSeats,
      priceCents: 0,
      sessions: [],
    },
    dinner: {
      key: "dinner",
      name: "Harvest dinner",
      slug: "harvest-dinner",
      capacity: sizes.dinnerSeats,
      priceCents: DINNER_PRICE_CENTS,
      sessions: [],
    },
    conference: {
      key: "conference",
      name: "Makers conference",
      slug: "makers-conference",
      capacity: null,
      priceCents: 0,
      sessions: ["Session 1", "Afternoon"],
    },
  };
}

/** Three bursts, such as a newsletter, a social post and a reminder, with a few stragglers after each. */
function burstOffset(random: ReturnType<typeof randomFor>, windowMs: number): number {
  const burst = random.pick([0, 0, 0, 0.35, 0.35, 0.7]);
  const straggle = -Math.log(1 - random.next()) * 0.06;

  return Math.round(Math.min(1, burst + straggle) * windowMs);
}

/** Plans everyone who tries to register. The same seed and sizes always give the same people and choices. */
export function planPeople(seed: string, sizes: Sizes): Person[] {
  const crowd: readonly (readonly [EventKey, number])[] = [
    ["fair", sizes.fairPeople],
    ["dinner", sizes.dinnerPeople],
    ["conference", sizes.conferencePeople],
  ];

  return crowd.flatMap(([event, count]) => {
    const order = randomFor(seed, event).shuffle(
      Array.from({ length: count }, (_, index) => index),
    );

    return order.map((turn, index): Person => {
      const id = `${event}-${index + 1}`;
      const random = randomFor(seed, id);
      const name = `${random.pick(FIRST_NAMES)} ${random.pick(LAST_NAMES)}`;

      return {
        id,
        name,
        email: `${id}@example.org`,
        event,
        /** Someone at the dinner already has a payment to get right, so their form is filled in once. */
        habit: event === "dinner" ? "none" : (HABITS[turn % HABITS.length] ?? "none"),
        payment: PAYMENTS[turn % PAYMENTS.length] ?? "pays",
        address: random.chance(ON_VENUE_WIFI)
          ? VENUE_WIFI
          : `127.${random.int(1, 76)}.${random.int(1, 250)}.${random.int(2, 250)}`,
        /** At the dinner, one buyer for each payment plan arrives before the rest, so that each plan gets a seat. */
        arrivesAfterMs:
          event === "dinner" && turn < PAYMENTS.length
            ? random.int(0, EARLY_DINER_MS)
            : burstOffset(random, sizes.swarmMs) + (event === "dinner" ? DINER_DELAY_MS : 0),
        fillsFormForMs: random.int(200, 2_500),
        patience: random.int(1, 3),
        dawdlesMs: random.int(500, 8_000),
        comesBackAfterMs: random.int(200, 4_000),
        reachesDoorAfterMs: burstOffset(random, sizes.doorsMs),
        noShow: random.chance(0.1),
      };
    });
  });
}
