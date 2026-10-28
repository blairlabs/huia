// The people and organisation in the local-development dataset written by
// `pnpm db:seed`. Events and everything under them are in devSeedEvents.ts.
//
// Plain data with no Convex imports, so Node scripts (such as the local auth
// issuer's seed generator) can import it too. Subjects are pinned: the local
// issuer mints tokens for these same ids, so seeded users line up with whoever
// signs in.

export const SEED_USER_KEYS = ["olivia", "sam"] as const;

export type SeedUserKey = (typeof SEED_USER_KEYS)[number];

export type SeedUser = {
  /** Authentik's `sub` claim, pinned so the issuer and the seed agree. */
  subject: string;
  email: string;
  firstName: string;
  lastName: string;
  /** Gradient for the avatar the local issuer serves; absent means no picture. */
  avatar?: SeedImage;
};

/** Two colours for a generated image (see convex/lib/devSeedImages.ts). */
export type SeedImage = { from: string; to: string };

export type SeedOrg = {
  name: string;
  accentColor: string;
  icon: SeedImage;
  logo: SeedImage;
  publicDescription: string;
};

export type SeedMembership = {
  user: SeedUserKey;
  role: "admin";
};

export const seedUsers = {
  olivia: {
    subject: "user_01LECTERNOLIVIA00000000000",
    email: "olivia@lectern.test",
    firstName: "Olivia",
    lastName: "Owner",
    avatar: { from: "#0e7490", to: "#164e63" },
  },
  sam: {
    subject: "user_01LECTERNSAM00000000000000",
    email: "sam@lectern.test",
    firstName: "Sam",
    lastName: "Member",
    avatar: { from: "#7c3aed", to: "#f472b6" },
  },
} as const satisfies Record<SeedUserKey, SeedUser>;

/** The one organisation. Its name, branding, and description are seeded, not hardcoded. */
export const seedOrg = {
  name: "UOACYS",
  accentColor: "#0e7490",
  icon: { from: "#0e7490", to: "#164e63" },
  logo: { from: "#0e7490", to: "#22d3ee" },
  publicDescription:
    "The University of Auckland Cyber Security Club. Workshops, CTFs, and talks for students who want to break things responsibly.",
} as const satisfies SeedOrg;

/**
 * Olivia is the admin. Sam has signed in but has no membership, so the holding
 * screen and the access screen can both be exercised locally.
 */
export const seedMemberships = [
  { user: "olivia", role: "admin" },
] as const satisfies readonly SeedMembership[];
