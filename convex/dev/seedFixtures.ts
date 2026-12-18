import type { OrganizationLink } from "@/shared/organizations";
import type { MembershipRole } from "@/shared/permissions";

/** Keys identifying the built-in dev seed users. */
export const SEED_USER_KEYS = ["olivia", "sam"] as const;

/** Union of keys for the built-in dev seed users. */
export type SeedUserKey = (typeof SEED_USER_KEYS)[number];

/** Fixture identity and profile fields for a dev seed user. */
export type SeedUser = {
  subject: string;
  email: string;
  firstName: string;
  lastName: string;
};

/** Two-colour gradient stop specification used to generate a PNG seed image. */
export type SeedImage = { from: string; to: string };

/** Fixture branding and public details for the seeded Organisation. */
export type SeedOrg = {
  links: OrganizationLink[];
  name: string;
  accentColor: string;
  logo: SeedImage;
  publicDescription: string;
};

/** Fixture Organisation Membership pairing a seed user key with a role. */
export type SeedMembership = {
  user: SeedUserKey;
  role: MembershipRole;
};

/** Map of built-in dev seed users keyed by `SeedUserKey`. */
export const seedUsers = {
  olivia: {
    subject: "user_01HUIAOLIVIA00000000000000",
    email: "olivia@wrenfield.example.org",
    firstName: "Olivia",
    lastName: "Owner",
  },
  sam: {
    subject: "user_01HUIASAM00000000000000000",
    email: "sam@wrenfield.example.org",
    firstName: "Sam",
    lastName: "Member",
  },
} as const satisfies Record<SeedUserKey, SeedUser>;

/** Fixture Organisation configuration for the seeded Wrenfield Commons group. */
export const seedOrg = {
  name: "Wrenfield Commons",
  accentColor: "#0e7490",
  logo: { from: "#0e7490", to: "#22d3ee" },
  publicDescription:
    "A community group in the fictional town of Wrenfield. Tech nights, hands-on workshops, kids' clubs and a seasonal night market, open to everyone.",
  links: [{ id: "website", platform: "website", url: "https://wrenfield.example.org/" }],
} as const satisfies SeedOrg;

/** Initial Organisation Memberships created during dev seeding. */
export const seedMemberships = [
  { user: "olivia", role: "admin" },
] as const satisfies readonly SeedMembership[];
