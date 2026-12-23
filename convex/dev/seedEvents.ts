import { shouldNeverHappen } from "@/shared/defects";
import type { ParticipantAnswerInput } from "@/shared/participant-answers";
import { DEFAULT_BADGE_FONT_FAMILY } from "@/shared/badge-config";
import type { BadgeConfig } from "@/shared/badge-config";
import type { DeliveryStatus } from "@/shared/delivery-status";
import type { DisputeStatus } from "@/shared/payment-disputes";
import type { EventStatus } from "@/shared/event-status";
import type { Doc } from "@/convex/_generated/dataModel";
import type { SeedImage } from "@/convex/dev/seedFixtures";
import { seedPeople, seedPeopleSlice } from "@/convex/dev/seedPeople";
import type { SeedPerson } from "@/convex/dev/seedPeople";

/** Identifier key for each fixture Event in the dev seed dataset. */
export type SeedEventKey =
  | "meetup"
  | "workshop"
  | "gala"
  | "nightMarket"
  | "hackathon"
  | "kidsCoding"
  | "python";

type SeedAnswer = NonNullable<ParticipantAnswerInput>;

/** Fixture definition for an Event's Participant Field in the dev seed dataset. */
export type SeedParticipantField = Pick<
  Doc<"participantFields">,
  "key" | "label" | "type" | "required" | "options"
>;

/** Fixture Check-in offset specifying the zero-based Check-in session index and minute offset from the Event start date plus `session` days. */
export type SeedCheckIn = { session: number; minute: number };

/** Fixture Registration for a seed Participant, including optional field answers, Check-ins, Discount Code, and Payment dispute state. */
export type SeedRegistration = SeedPerson & {
  answers?: Record<string, SeedAnswer>;
  checkIns?: SeedCheckIn[];
  discountCode?: string;
  dispute?: Extract<DisputeStatus, "under_review" | "lost">;
};

/** Fixture Discount Code configuration for a paid seed Event. */
export type SeedDiscountCode = Pick<
  Doc<"discountCodes">,
  "code" | "type" | "value" | "maxUses" | "usedCount" | "active"
>;

type DeliveryOutcome =
  | { status: Extract<DeliveryStatus, "sent" | "delivered" | "complained"> }
  | { status: Extract<DeliveryStatus, "bounced" | "failed">; error: string };

/** Fixture email Campaign in the dev seed dataset, either already sent with per-recipient delivery outcomes or scheduled for future dispatch. */
export type SeedCampaign =
  | {
      status: "sent";
      subject: string;
      body: string[];
      daysBeforeSeed: number;
      outcomes: Record<number, DeliveryOutcome>;
    }
  | {
      status: "scheduled";
      subject: string;
      body: string[];
      sendInHours: number;
    };

/** Complete fixture definition for a seeded Event and its fields, Registrations, Waitlist Entries, Discount Codes, Campaigns, and Badge Template. */
export type SeedEvent = {
  key: SeedEventKey;
  name: string;
  status: EventStatus;
  ticketPriceCents: number;
  capacity?: number;
  allowMultipleRegistrationsPerEmail?: boolean;
  location: string;
  contactEmail?: string;
  startInDays: number;
  durationDays?: number;
  startTime?: number;
  endTime?: number;
  checkInSessions?: string[];
  description: string[];
  cover?: SeedImage;
  waitlistConfirmationText?: string;
  fields?: SeedParticipantField[];
  registrations?: SeedRegistration[];
  waitlist?: SeedPerson[];
  discountCodes?: SeedDiscountCode[];
  campaigns?: SeedCampaign[];
  badgeTemplate?: BadgeConfig;
};

const DIETARY = ["None", "Vegetarian", "Vegan", "Gluten free"];

const COMPANIES = [
  "Kestrel Software",
  "Millrace Bakery",
  "Wrenfield Library",
  "Freelance",
  "Tidepool Design",
  "Larkspur Freight",
];

const TOPICS = [
  "Accessible forms for community groups",
  "",
  "Running a website on a shoestring",
  "",
  "Te reo Māori in product copy",
  "",
];

function cycled(items: readonly string[], index: number): string {
  return items[index % items.length] ?? shouldNeverHappen("Cannot cycle through an empty list");
}

function meetupRegistrations(): SeedRegistration[] {
  return seedPeopleSlice(0, 16).map((person, i) =>
    Object.assign({}, person, {
      answers: {
        company: i % 5 === 4 ? "" : cycled(COMPANIES, i),
        "dietary-requirements": seedOptionAnswer(
          DIETARY[i % 7 < 4 ? i % 7 : 0] ?? shouldNeverHappen("Seed dietary option missing"),
        ),
        "talk-topics": cycled(TOPICS, i),
        "happy-to-be-photographed": i % 3 !== 1,
      },
    }),
  );
}

function nightMarketRegistrations(): SeedRegistration[] {
  const missedFriday = new Set([2, 9, 13]);
  const missedSaturday = new Set([4, 6, 9, 11]);

  return seedPeopleSlice(10, 16).map((person, i) =>
    Object.assign({}, person, {
      checkIns: [
        ...(missedFriday.has(i) ? [] : [{ session: 0, minute: 17 * 60 + 30 + i * 4 }]),
        ...(missedSaturday.has(i) ? [] : [{ session: 1, minute: 16 * 60 + i * 5 }]),
      ],
    }),
  );
}

function workshopRegistrations(): SeedRegistration[] {
  const payments = [
    { discountCode: "EARLYBIRD" },
    { discountCode: "EARLYBIRD" },
    { discountCode: "EARLYBIRD" },
    { discountCode: "EARLYBIRD" },
    {},
    { discountCode: "FRIENDS5" },
    { dispute: "under_review" },
    { dispute: "lost" },
  ] satisfies Pick<SeedRegistration, "discountCode" | "dispute">[];

  return seedPeopleSlice(26, payments.length).map((person, i) =>
    Object.assign({}, person, payments[i]),
  );
}

function seedPersonEmail(index: number): string {
  const person = seedPeople[index] ?? shouldNeverHappen(`No seed person at index ${index}`);

  return person.email;
}

function kidsCodingRegistrations(): SeedRegistration[] {
  return [
    { name: "Kauri Ngata", email: seedPersonEmail(0), answers: { age: seedOptionAnswer("8–9") } },
    { name: "Moana Ngata", email: seedPersonEmail(0), answers: { age: seedOptionAnswer("12–13") } },
    { name: "Leo Wilson", email: seedPersonEmail(3), answers: { age: seedOptionAnswer("10–11") } },
    { name: "Ivy Chen", email: seedPersonEmail(9), answers: { age: seedOptionAnswer("10–11") } },
    { name: "Finn Chen", email: seedPersonEmail(9), answers: { age: seedOptionAnswer("8–9") } },
    {
      name: "Tui Faleolo",
      email: seedPersonEmail(14),
      answers: { age: seedOptionAnswer("12–13") },
    },
  ];
}

const meetupBadge: BadgeConfig = {
  paperSize: "a4",
  badge: { widthMm: 90, heightMm: 120 },
  orgLogoHeightMm: 10,
  sponsorLogoHeightMm: 10,
  showLogo: true,
  showSponsorLogos: false,
  accentEnabled: true,
  accentColorSource: "organization",
  lineGapMm: 1.5,
  lines: [
    {
      id: "name",
      template: "{{ name }}",
      position: "middle",
      fontFamily: DEFAULT_BADGE_FONT_FAMILY,
      fontSizePt: 24,
      fontWeight: 600,
      textColor: "#000000",
      order: 0,
    },
    {
      id: "company",
      template: "{{ company }}",
      position: "middle",
      fontFamily: DEFAULT_BADGE_FONT_FAMILY,
      fontSizePt: 14,
      fontWeight: 400,
      textColor: "#333333",
      order: 1,
    },
    {
      id: "event",
      template: "Wrenfield Tech Night",
      position: "bottom",
      fontFamily: DEFAULT_BADGE_FONT_FAMILY,
      fontSizePt: 10,
      fontWeight: 500,
      textColor: "#0e7490",
      order: 2,
    },
  ],
};

function seedOptionId(label: string): string {
  return `option-${label
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, "-")
    .replaceAll(/^-|-$/gu, "")}`;
}

function seedOptions(labels: readonly string[]) {
  return labels.map((label) => ({ id: seedOptionId(label), label }));
}

function seedOptionAnswer(label: string) {
  return { optionId: seedOptionId(label), label };
}

/** Canonical fixture Events across Draft, Waitlist, Open, and Closed statuses used by the local dev seed. */
export const seedEvents: readonly SeedEvent[] = [
  {
    key: "meetup",
    name: "Wrenfield Tech Night",
    status: "open",
    ticketPriceCents: 0,
    location: "Wrenfield Community Hall, 14 Elm Street",
    contactEmail: "hello@wrenfield.example.org",
    startInDays: 21,
    startTime: 17 * 60 + 30,
    endTime: 21 * 60,
    description: [
      "An evening of lightning talks and pizza in the community hall.",
      "Five speakers, five minutes each, then plenty of time to talk. Doors open at 5:30pm.",
    ],
    cover: { from: "#0e7490", to: "#f59e0b" },
    fields: [
      { key: "company", label: "Company", type: "text", required: false },
      {
        key: "dietary-requirements",
        label: "Dietary requirements",
        type: "select",
        required: true,
        options: seedOptions(DIETARY),
      },
      {
        key: "talk-topics",
        label: "Talk topics",
        type: "textarea",
        required: false,
      },
      {
        key: "happy-to-be-photographed",
        label: "Happy to be photographed",
        type: "checkbox",
        required: false,
      },
    ],
    registrations: meetupRegistrations(),
    campaigns: [
      {
        status: "sent",
        subject: "Venue details for Wrenfield Tech Night",
        body: [
          "Kia ora {{ name }},",
          "We're in the main room of the community hall on Elm Street. Doors open at 5:30pm and the first talk starts at 6.",
          "See you there, Wrenfield Commons",
        ],
        daysBeforeSeed: 2,
        outcomes: {
          3: { status: "bounced", error: "Mailbox does not exist" },
          7: { status: "sent" },
          11: { status: "complained" },
          14: { status: "failed", error: "Send did not complete" },
        },
      },
      {
        status: "scheduled",
        subject: "See you tomorrow at Wrenfield Tech Night",
        body: [
          "Kia ora {{ name }},",
          "A quick reminder that Wrenfield Tech Night is tomorrow. Bring your ticket on your phone.",
          "Wrenfield Commons",
        ],
        sendInHours: 19 * 24 + 21,
      },
    ],
    badgeTemplate: meetupBadge,
  },
  {
    key: "workshop",
    name: "Woodworking for Beginners",
    status: "open",
    ticketPriceCents: 2500,
    location: "The Shed, 4 Mill Lane, Wrenfield",
    contactEmail: "workshops@wrenfield.example.org",
    startInDays: 35,
    description: [
      "Build a small step stool in an afternoon, with tools and timber provided.",
      "Wear closed shoes. Afternoon tea is included.",
    ],
    cover: { from: "#7c3aed", to: "#f472b6" },
    registrations: workshopRegistrations(),
    discountCodes: [
      { code: "EARLYBIRD", type: "percent", value: 20, maxUses: 10, usedCount: 4, active: true },
      { code: "FRIENDS5", type: "amount", value: 500, usedCount: 1, active: true },
      { code: "HELPERS-FREE", type: "free", value: 0, maxUses: 5, usedCount: 0, active: false },
    ],
  },
  {
    key: "gala",
    name: "Midwinter Dinner",
    status: "waitlist",
    ticketPriceCents: 0,
    location: "Wrenfield Community Hall, 14 Elm Street",
    startInDays: 60,
    description: [
      "A shared dinner to thank everyone who pitched in this year. Seats went fast last year, so registration opens to the waitlist first.",
    ],
    cover: { from: "#1e3a8a", to: "#a5b4fc" },
    waitlistConfirmationText: "We'll email you the moment registration opens.",
    waitlist: [...seedPeopleSlice(34, 2), ...seedPeopleSlice(44, 6)],
  },
  {
    key: "nightMarket",
    name: "Spring Night Market",
    status: "closed",
    ticketPriceCents: 0,
    location: "Riverside Green, Wrenfield",
    startInDays: -10,
    durationDays: 2,
    checkInSessions: ["Friday night", "Saturday night"],
    description: ["Food, live music and stalls from local makers over two evenings by the river."],
    cover: { from: "#312e81", to: "#facc15" },
    registrations: nightMarketRegistrations(),
  },
  {
    key: "hackathon",
    name: "Community Hackathon",
    status: "draft",
    ticketPriceCents: 0,
    location: "Wrenfield Library, Level 2",
    startInDays: 90,
    durationDays: 2,
    description: ["Two days of building tools for local volunteer groups. Still being planned."],
  },
  {
    key: "kidsCoding",
    name: "Kids Coding Club",
    status: "open",
    ticketPriceCents: 0,
    capacity: 25,
    allowMultipleRegistrationsPerEmail: true,
    location: "Wrenfield Library, Level 2",
    startInDays: 14,
    description: [
      "Scratch and micro:bit projects for 8 to 13 year olds. Parents and caregivers stay on site.",
    ],
    cover: { from: "#15803d", to: "#fde047" },
    fields: [
      {
        key: "age",
        label: "Age",
        type: "select",
        required: true,
        options: seedOptions(["8–9", "10–11", "12–13"]),
      },
    ],
    registrations: kidsCodingRegistrations(),
  },
  {
    key: "python",
    name: "Python for Beginners",
    status: "open",
    ticketPriceCents: 0,
    location: "Wrenfield Library, Level 2",
    startInDays: 28,
    description: ["Write your first Python program in an afternoon. No experience needed."],
    registrations: seedPeopleSlice(40, 4),
  },
];
