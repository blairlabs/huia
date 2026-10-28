// The people and Organisations in the local-development dataset written by
// `pnpm db:seed`. Events and everything under them are in devSeedEvents.ts.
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
  branding: SeedBranding;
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

/** Two colours for a generated image (see convex/lib/devSeedImages.ts). */
export type SeedImage = { from: string; to: string };

/** An Organisation's Branding and public description, written by `pnpm db:seed`. */
export type SeedBranding = {
  accentColor: string;
  icon: SeedImage;
  logo: SeedImage;
  publicDescription: string;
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
    branding: {
      accentColor: "#0e7490",
      icon: { from: "#0e7490", to: "#164e63" },
      logo: { from: "#0e7490", to: "#22d3ee" },
      publicDescription:
        "Meetups, workshops and community nights around the Wellington waterfront.",
    },
  },
  kiwi: {
    workosOrgId: "org_01LECTERNKIWI0000000000000",
    name: "Kiwi Code Club",
    stripeConnected: false,
    branding: {
      accentColor: "#15803d",
      icon: { from: "#15803d", to: "#a3e635" },
      logo: { from: "#14532d", to: "#4ade80" },
      publicDescription: "Free coding sessions for young people in Ōtautahi Christchurch.",
    },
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
