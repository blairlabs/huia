import { Effect } from "effect";
import { randomFor } from "./random.ts";
import { planTypedText } from "./typedText.ts";

/** Which of the day's events something belongs to. */
export type EventKey = "fair" | "dinner" | "conference" | "tasting" | "workshop";

/** A code the organiser gives out, with how often it may be used or `null` for no limit. */
export type DiscountCode = {
  readonly code: string;
  readonly percent: number;
  readonly maxUses: number | null;
};

/** An event the organiser sets up before registrations open, and changes when its scene says so. */
export type EventPlan = {
  readonly key: EventKey;
  readonly name: string;
  readonly slug: string;
  /** Number of seats now, or `null` for no limit. */
  capacity: number | null;
  /** Price now, before any discount. */
  priceCents: number;
  readonly discountCodes: readonly DiscountCode[];
  /** Check-in sessions in order, or none for an event people check in to once. The first keeps the name the app gives it. */
  readonly sessions: readonly string[];
};

/** What one person does differently from someone who fills in the form once and leaves. */
type Habit =
  | "none"
  | "double-clicks"
  | "retries"
  | "loses-connection"
  | "mistypes-code"
  | "registers-twice"
  /** Registers for the fair and goes straight on to the conference, from the same phone and address. */
  | "registers-for-two";

/** What a person at the dinner does once Stripe asks for money. */
type PaymentPlan =
  | "pays"
  | "cancels"
  | "expires"
  | "late-webhook"
  | "duplicate-webhook"
  | "free-code"
  | "wrong-code"
  | "half-price"
  /** Spots a mistake at the payment page and corrects the form, as `correctAtPayment` plays out. */
  | "corrects";

/** One virtual member of the public, with every choice made in advance. */
export type Person = {
  readonly id: string;
  readonly name: string;
  /** Made-up text they answer written questions with, if any. */
  readonly writes?: string | undefined;
  /** Their address in the form the app stores it. */
  readonly email: string;
  /** Their address as they type it, perhaps in capitals or with a space around it. */
  readonly typesEmailAs: string;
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
  /** How many people the organiser adds to the conference from a spreadsheet during the rush. */
  readonly importedPeople: number;
  readonly helpers: number;
  /** People who register at the door and are scanned straight away. */
  readonly walkUps: number;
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
    importedPeople: 40,
    helpers: 3,
    walkUps: 5,
    cancellations: 3,
    swarmMs: 8_000,
    doorsMs: 6_000,
  },
  large: {
    fairPeople: 300,
    fairSeats: 150,
    dinnerPeople: 60,
    dinnerSeats: 36,
    conferencePeople: 60,
    importedPeople: 600,
    helpers: 6,
    walkUps: 40,
    cancellations: 10,
    swarmMs: 90_000,
    doorsMs: 60_000,
  },
} as const satisfies Record<string, Sizes>;

/** Price of a dinner ticket before any discount. */
const DINNER_PRICE_CENTS = 4_500;

/** Discount codes the organiser creates for the dinner. */
export const DISCOUNT_CODES = {
  half: { code: "EARLYBIRD50", percent: 50, maxUses: null },
  free: { code: "VOLUNTEER100", percent: 100, maxUses: null },
} as const satisfies Record<string, DiscountCode>;

/** Discount code for the tasting that only the first three people may use. */
export const LIMITED_CODE = {
  code: "FIRSTTHREE",
  percent: 50,
  maxUses: 3,
} as const satisfies DiscountCode;

const VENUE_WIFI = "127.77.0.1";

/** Share of people registering from the venue's Wi-Fi rather than their own connection. */
const ON_VENUE_WIFI = 0.25;

const FIRST_NAMES = ["Aroha", "Ben", "Chloe", "Dev", "Eru", "Fatima", "Grace", "Hemi", "Isla"];
const LAST_NAMES = ["Ngāta", "Walker", "O'Brien", "Okafor", "Tāne", "Müller", "Larsen, Jr", "Kim"];

/** A name that would show in bold if an email or page treated it as HTML. */
export const MARKUP_NAME = "<b>Bobby</b>";

/** Names that real forms get and that often break something: other scripts, emoji, very long, and ones a spreadsheet or page could run. */
export const UNUSUAL_NAMES = [
  "李小龍",
  "محمد عبد الله",
  "Zoë 🎈 Fairweather",
  "=SUM(1+1) Accounts",
  "+64 Dial Tone",
  "Ngọc Ánh Nguyễn",
  `${MARKUP_NAME} & Sons`,
  'Dwayne "The Rock" Johnson',
  `Hubert Blaine ${"Wolfeschlegelsteinhausen".repeat(5)}`,
];

const ODD_NAME = 0.3;

const ODD_ANSWER = 0.5;

/** Habits dealt out in turn, so that every one appears even in a small crowd. */
const HABITS: readonly Habit[] = [
  "none",
  "double-clicks",
  "none",
  "mistypes-code",
  "none",
  "retries",
  "registers-twice",
  "none",
  "registers-for-two",
  "loses-connection",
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
  "corrects",
];

const EARLY_DINER_MS = 2_000;
const DINER_DELAY_MS = 14_000;

/** What `event` costs someone with this plan, worked out from the organiser's prices rather than from what the app charges. */
export function priceFor({ priceCents }: EventPlan, plan: PaymentPlan): number {
  if (plan === "half-price") return priceCents * (1 - DISCOUNT_CODES.half.percent / 100);

  return plan === "free-code" ? 0 : priceCents;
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
      discountCodes: [],
      sessions: [],
    },
    dinner: {
      key: "dinner",
      name: "Harvest dinner",
      slug: "harvest-dinner",
      capacity: sizes.dinnerSeats,
      priceCents: DINNER_PRICE_CENTS,
      discountCodes: Object.values(DISCOUNT_CODES),
      sessions: [],
    },
    conference: {
      key: "conference",
      name: "Makers conference",
      slug: "makers-conference",
      capacity: null,
      priceCents: 0,
      discountCodes: [],
      sessions: ["Session 1", "Afternoon"],
    },
    tasting: {
      key: "tasting",
      name: "Cheese tasting",
      slug: "cheese-tasting",
      capacity: 6,
      priceCents: 2_000,
      discountCodes: [LIMITED_CODE],
      sessions: [],
    },
    workshop: {
      key: "workshop",
      name: "Soap workshop",
      slug: "soap-workshop",
      capacity: null,
      priceCents: 2_500,
      discountCodes: [],
      sessions: [],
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
export const planPeople = Effect.fn("planPeople")(function* (seed: string, sizes: Sizes) {
  const crowd: readonly (readonly [EventKey, number])[] = [
    ["fair", sizes.fairPeople],
    ["dinner", sizes.dinnerPeople],
    ["conference", sizes.conferencePeople],
  ];

  const typed = yield* planTypedText(
    seed,
    crowd.reduce((total, [, count]) => total + count, 0),
  );

  /** One each for the first people at the conference, where there is a seat for everyone. */
  const unusualNames = UNUSUAL_NAMES.values();

  return crowd.flatMap(([event, count], crowdIndex) => {
    const before = crowd.slice(0, crowdIndex).reduce((total, [, size]) => total + size, 0);

    const order = randomFor(seed, event).shuffle(
      Array.from({ length: count }, (_, index) => index),
    );

    return order.map((turn, index): Person => {
      const id = `${event}-${index + 1}`;
      const random = randomFor(seed, id);
      const plainName = `${random.pick(FIRST_NAMES)} ${random.pick(LAST_NAMES)}`;
      const habit = HABITS[turn % HABITS.length] ?? "none";
      const madeUp = typed[before + index];
      const madeUpName = random.chance(ODD_NAME) ? madeUp?.name : undefined;

      const unusualName = event === "conference" ? unusualNames.next().value : undefined;

      const suffix = random.pick(["", "", "", "+tickets", `.${madeUp?.mailbox ?? ""}`]);
      const email = `${id}${suffix}@example.org`;

      /** Someone at the dinner already has a payment to get right, so their form is filled in once. The first buyer loses their connection just as they press the button. */
      const dinerHabit: Habit = turn === 0 ? "loses-connection" : "none";

      return {
        id,
        name: unusualName ?? madeUpName ?? plainName,
        writes: random.chance(ODD_ANSWER) ? madeUp?.answer : undefined,
        email,
        typesEmailAs: random.chance(0.15) ? ` ${email.toUpperCase()} ` : email,
        event,
        habit: event === "dinner" ? dinerHabit : habit,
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
});

/** Plans one more person, for a scene that decides for itself what they do. */
export function planGuest(seed: string, event: EventKey, name: string): Person {
  const random = randomFor(seed, `${event} guest ${name}`);
  const email = `${event}.${name.toLowerCase()}@example.org`;

  return {
    id: `${event}-${name.toLowerCase()}`,
    name,
    email,
    typesEmailAs: email,
    event,
    habit: "none",
    payment: "pays",
    address: `127.79.${random.int(1, 250)}.${random.int(2, 250)}`,
    arrivesAfterMs: 0,
    fillsFormForMs: 0,
    patience: 3,
    dawdlesMs: random.int(500, 2_000),
    comesBackAfterMs: random.int(200, 2_000),
    reachesDoorAfterMs: 0,
    noShow: false,
  };
}
