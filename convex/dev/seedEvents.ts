import type { BadgeConfigInput } from "@/shared/badge-config";
import type { ParticipantFieldFilledBy, ParticipantFieldType } from "@/shared/participant-answers";
import type { SeedImage } from "./seedFixtures";
import { seedPeople, seedPeopleSlice, type SeedPerson } from "./seedPeople";

export type SeedEventKey =
  | "meetup"
  | "workshop"
  | "gala"
  | "nightMarket"
  | "hackathon"
  | "kidsCoding"
  | "python";

type SeedAnswer = string | boolean;

export type SeedParticipantField = {
  key: string;
  label: string;
  type: ParticipantFieldType;
  filledBy?: ParticipantFieldFilledBy;
  required: boolean;
  options?: string[];
};

export type SeedRegistration = SeedPerson & {
  answers?: Record<string, SeedAnswer>;
  checkedInAtMinute?: number;
};

export type SeedDiscountCode = {
  code: string;
  type: "percent" | "amount" | "free";
  value: number;
  maxUses?: number;
  usedCount: number;
  active: boolean;
};

type DeliveryOutcome =
  | { status: "sent" | "delivered" | "complained" }
  | { status: "bounced" | "failed"; error: string };

export type SeedCampaign =
  | {
      status: "sent";
      subject: string;
      body: string;
      daysBeforeSeed: number;
      outcomes: Record<number, DeliveryOutcome>;
    }
  | {
      status: "scheduled";
      subject: string;
      body: string;
      sendInHours: number;
    };

export type SeedEvent = {
  key: SeedEventKey;
  name: string;
  status: "draft" | "waitlist" | "accepting" | "closed";
  ticketPriceCents: number;
  capacity?: number;
  allowMultipleRegistrationsPerEmail?: boolean;
  location: string;
  contactEmail?: string;
  startInDays: number;
  durationDays?: number;
  description: string[];
  cover?: SeedImage;
  waitlistConfirmationText?: string;
  fields?: SeedParticipantField[];
  registrations?: SeedRegistration[];
  waitlist?: SeedPerson[];
  discountCodes?: SeedDiscountCode[];
  campaigns?: SeedCampaign[];
  badgeTemplate?: BadgeConfigInput;
};

const DIETARY = ["None", "Vegetarian", "Vegan", "Gluten free"];
const COMPANIES = ["Xero", "Trade Me", "Datacom", "Freelance", "Victoria University", "Spark"];

const TOPICS = [
  "Accessibility in government services",
  "",
  "Running Postgres on a budget",
  "",
  "Te reo Māori in product copy",
  "",
];

const COUNTRY_CODES = [
  "NP",
  "BT",
  "BR",
  "SA",
  "MX",
  "KI",
  "CH",
  "VA",
  "NZ",
  "JP",
  "GB",
  "US",
  "ZA",
  "LK",
  "CA",
  "KR",
];

function meetupRegistrations(): SeedRegistration[] {
  return seedPeopleSlice(0, 16).map((person, i) =>
    Object.assign({}, person, {
      answers: {
        company: i % 5 === 4 ? "" : COMPANIES[i % COMPANIES.length],
        "dietary-requirements": DIETARY[i % 7 < 4 ? i % 7 : 0],
        "talk-topics": TOPICS[i % TOPICS.length],
        "happy-to-be-photographed": i % 3 !== 1,
        country: COUNTRY_CODES[i % COUNTRY_CODES.length],
      },
    }),
  );
}

function nightMarketRegistrations(): SeedRegistration[] {
  const notCheckedIn = new Set([4, 9, 13]);

  return seedPeopleSlice(10, 16).map((person, i) =>
    Object.assign({}, person, {
      checkedInAtMinute: notCheckedIn.has(i) ? undefined : 17 * 60 + 30 + i * 4,
    }),
  );
}

function seedPersonEmail(index: number): string {
  return seedPeople[index].email;
}

function kidsCodingRegistrations(): SeedRegistration[] {
  return [
    { name: "Kauri Ngata", email: seedPersonEmail(0), answers: { age: "8–9" } },
    { name: "Moana Ngata", email: seedPersonEmail(0), answers: { age: "12–13" } },
    { name: "Leo Wilson", email: seedPersonEmail(3), answers: { age: "10–11" } },
    { name: "Ivy Chen", email: seedPersonEmail(9), answers: { age: "10–11" } },
    { name: "Finn Chen", email: seedPersonEmail(9), answers: { age: "8–9" } },
    { name: "Tui Faleolo", email: seedPersonEmail(14), answers: { age: "12–13" } },
  ];
}

const meetupBadge: BadgeConfigInput = {
  kind: "badge",
  paperSize: "a4",
  sheetOrientation: "portrait",
  sheetMarginMm: 8,
  sheetBadgeGapXMm: 4,
  sheetBadgeGapYMm: 4,
  badge: { widthMm: 90, heightMm: 120, cornerRadiusMm: 6, contentPaddingMm: 6 },
  orgLogoHeightMm: 10,
  orgLogoAlignment: "center",
  sponsorLogoHeightMm: 10,
  sponsorLogoAlignment: "left",
  showLogo: true,
  showSponsorLogos: false,
  cutGuides: { enabled: true, color: "#cccccc", strokeWidthMm: 0.4 },
  accentEnabled: true,
  accentColorSource: "organization",
  accentHeightMm: 6,
  lineGapMm: 1.5,
  sponsorLogoGapMm: 4,
  orgLogoTextGapMm: 4,
  sponsorLogoTextGapMm: 4,
  lines: [
    {
      kind: "text",
      id: "name",
      template: "{{ name }}",
      position: "middle",
      horizontalAlignment: "center",
      fontFamily: "IBM Plex Sans",
      fontSizePt: 24,
      fontWeight: 600,
      textColor: "#000000",
      order: 0,
    },
    {
      kind: "countryFlag",
      id: "flag",
      fieldKey: "country",
      position: "middle",
      horizontalAlignment: "center",
      heightMm: 14,
      order: 1,
    },
    {
      kind: "text",
      id: "company",
      template: "{{ company }}",
      position: "middle",
      horizontalAlignment: "center",
      fontFamily: "IBM Plex Sans",
      fontSizePt: 14,
      fontWeight: 400,
      textColor: "#333333",
      order: 2,
    },
    {
      kind: "text",
      id: "event",
      template: "Harbour Tech Meetup",
      position: "bottom",
      horizontalAlignment: "center",
      fontFamily: "IBM Plex Sans",
      fontSizePt: 10,
      fontWeight: 500,
      textColor: "#0e7490",
      order: 3,
    },
  ],
};

export const seedEvents: readonly SeedEvent[] = [
  {
    key: "meetup",
    name: "Harbour Tech Meetup",
    status: "accepting",
    ticketPriceCents: 0,
    location: "Shed 6, Queens Wharf, Wellington",
    contactEmail: "hello@harbour.example.com",
    startInDays: 21,
    description: [
      "An evening of lightning talks and pizza on the waterfront.",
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
        options: DIETARY,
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
      { key: "country", label: "Country", type: "country", filledBy: "admin", required: false },
    ],
    registrations: meetupRegistrations(),
    campaigns: [
      {
        status: "sent",
        subject: "Venue details for Harbour Tech Meetup",
        body: "Kia ora {{ name }},\n\nWe're in Shed 6 on Queens Wharf. Doors open at 5:30pm and the first talk starts at 6.\n\nSee you there,\nHarbour Events",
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
        subject: "See you tomorrow at Harbour Tech Meetup",
        body: "Kia ora {{ name }},\n\nA quick reminder that Harbour Tech Meetup is tomorrow. Bring your Ticket on your phone.\n\nHarbour Events",
        sendInHours: 19 * 24 + 21,
      },
    ],
    badgeTemplate: meetupBadge,
  },
  {
    key: "workshop",
    name: "Harbour Design Workshop",
    status: "accepting",
    ticketPriceCents: 2500,
    location: "Tapu Te Ranga Room, Te Papa, Wellington",
    startInDays: 35,
    description: [
      "A hands-on afternoon of service design, with a paid ticket to test checkout.",
      "Bring a laptop. Afternoon tea is included.",
    ],
    cover: { from: "#7c3aed", to: "#f472b6" },
    registrations: seedPeopleSlice(26, 8),
    discountCodes: [
      { code: "EARLYBIRD", type: "percent", value: 20, maxUses: 10, usedCount: 4, active: true },
      { code: "FRIENDS", type: "amount", value: 500, usedCount: 1, active: true },
      { code: "CREW", type: "free", value: 0, maxUses: 5, usedCount: 0, active: false },
    ],
  },
  {
    key: "gala",
    name: "Harbour Winter Gala",
    status: "waitlist",
    ticketPriceCents: 0,
    location: "Wellington Town Hall",
    startInDays: 60,
    description: [
      "Our end-of-year celebration. Tickets went fast last year, so registration opens to the Waitlist first.",
    ],
    cover: { from: "#1e3a8a", to: "#a5b4fc" },
    waitlistConfirmationText: "We'll email you the moment registration opens.",
    waitlist: [...seedPeopleSlice(34, 2), ...seedPeopleSlice(44, 6)],
  },
  {
    key: "nightMarket",
    name: "Harbour Night Market",
    status: "closed",
    ticketPriceCents: 0,
    location: "Frank Kitts Park, Wellington",
    startInDays: -10,
    description: ["Kai, live music and stalls from local makers on the waterfront."],
    cover: { from: "#312e81", to: "#facc15" },
    registrations: nightMarketRegistrations(),
  },
  {
    key: "hackathon",
    name: "Harbour Spring Hackathon",
    status: "draft",
    ticketPriceCents: 0,
    location: "BizDojo, Willis Street, Wellington",
    startInDays: 90,
    durationDays: 2,
    description: ["Two days of building for local charities. Still being planned."],
  },
  {
    key: "kidsCoding",
    name: "Kids Coding Saturday",
    status: "accepting",
    ticketPriceCents: 0,
    capacity: 25,
    allowMultipleRegistrationsPerEmail: true,
    location: "Tūranga Central Library, Christchurch",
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
        options: ["8–9", "10–11", "12–13"],
      },
    ],
    registrations: kidsCodingRegistrations(),
  },
  {
    key: "python",
    name: "Python for Beginners",
    status: "accepting",
    ticketPriceCents: 0,
    location: "Tūranga Central Library, Christchurch",
    startInDays: 28,
    description: ["Write your first Python program in an afternoon. No experience needed."],
    registrations: seedPeopleSlice(40, 4),
  },
];
