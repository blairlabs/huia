// The fixed local-development dataset written by `pnpm db:seed`.
//
// Plain data with no Convex imports, so Node scripts (such as the WorkOS
// Emulate seed generator) can import it too. WorkOS ids are pinned: the local
// auth emulator issues tokens for these same ids, so seeded users, orgs, and
// memberships line up with whoever signs in. Each id is the WorkOS prefix
// plus 26 characters.

export type SeedUserKey = "olivia" | "sam" | "nora";
export type SeedOrgKey = "harbour" | "kiwi";

export type SeedUser = {
  workosUserId: string;
  email: string;
  firstName: string;
  lastName: string;
};

export type SeedOrg = {
  workosOrgId: string;
  name: string;
  /** Whether the Stripe emulator seeds a connected account with payments enabled. */
  stripeConnected: boolean;
};

export type SeedMembership = {
  workosMembershipId: string;
  user: SeedUserKey;
  org: SeedOrgKey;
  role: "owner" | "member";
};

/**
 * A pending WorkOS invitation. The invitation itself lives only in WorkOS, but
 * WorkOS creates the invitee's user and a pending membership straight away and
 * its webhooks mirror both into Convex, so `pnpm db:seed` writes them too.
 */
export type SeedInvitation = {
  workosUserId: string;
  workosMembershipId: string;
  email: string;
  org: SeedOrgKey;
};

export type SeedEvent = {
  org: SeedOrgKey;
  name: string;
  status: "draft" | "waitlist" | "accepting" | "closed";
  ticketPriceCents: number;
  location: string;
  /** Days from the seed date (UTC) to the start date; negative for past events. */
  startInDays: number;
  /** Length in days, inclusive. Defaults to a single day. */
  durationDays?: number;
  summary: string;
};

export const seedUsers = {
  olivia: {
    workosUserId: "user_01LECTERNOLIVIA00000000000",
    email: "olivia@lectern.test",
    firstName: "Olivia",
    lastName: "Owner",
  },
  sam: {
    workosUserId: "user_01LECTERNSAM00000000000000",
    email: "sam@lectern.test",
    firstName: "Sam",
    lastName: "Member",
  },
  nora: {
    workosUserId: "user_01LECTERNNORA0000000000000",
    email: "nora@lectern.test",
    firstName: "Nora",
    lastName: "Noorg",
  },
} as const satisfies Record<SeedUserKey, SeedUser>;

export const seedOrgs = {
  harbour: {
    workosOrgId: "org_01LECTERNHARBOUR0000000000",
    name: "Harbour Events",
    stripeConnected: true,
  },
  kiwi: {
    workosOrgId: "org_01LECTERNKIWI0000000000000",
    name: "Kiwi Code Club",
    stripeConnected: false,
  },
} as const satisfies Record<SeedOrgKey, SeedOrg>;

/**
 * The pinned connected account the Stripe emulator seeds for an org with
 * `stripeConnected`, and `pnpm db:seed` links the org to.
 */
export function seedStripeAccountId(org: SeedOrgKey): string {
  return `acct_lectern_${org}`;
}

export const seedMemberships = [
  {
    workosMembershipId: "om_01LECTERNOLIVIAHARBOUR0000",
    user: "olivia",
    org: "harbour",
    role: "owner",
  },
  {
    workosMembershipId: "om_01LECTERNOLIVIAKIWI0000000",
    user: "olivia",
    org: "kiwi",
    role: "owner",
  },
  {
    workosMembershipId: "om_01LECTERNSAMHARBOUR0000000",
    user: "sam",
    org: "harbour",
    role: "member",
  },
] as const satisfies readonly SeedMembership[];

export const seedInvitations = [
  {
    workosUserId: "user_01LECTERNPRIYA000000000000",
    workosMembershipId: "om_01LECTERNPRIYAHARBOUR00000",
    email: "priya@lectern.test",
    org: "harbour",
  },
] as const satisfies readonly SeedInvitation[];

export const seedEvents: readonly SeedEvent[] = [
  {
    org: "harbour",
    name: "Harbour Tech Meetup",
    status: "accepting",
    ticketPriceCents: 0,
    location: "Shed 6, Queens Wharf, Wellington",
    startInDays: 21,
    summary: "An evening of lightning talks and pizza on the waterfront.",
  },
  {
    org: "harbour",
    name: "Harbour Design Workshop",
    status: "accepting",
    ticketPriceCents: 2500,
    location: "Tapu Te Ranga Room, Te Papa, Wellington",
    startInDays: 35,
    summary: "A hands-on afternoon of service design, with a paid ticket to test checkout.",
  },
];
