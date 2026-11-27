import type { OrganizationLink } from "@/shared/organisations";
import type { MembershipRole } from "@/shared/permissions";

export const SEED_USER_KEYS = ["olivia", "sam"] as const;

export type SeedUserKey = (typeof SEED_USER_KEYS)[number];

export type SeedUser = {
  subject: string;
  email: string;
  firstName: string;
  lastName: string;
};

export type SeedImage = { from: string; to: string };

export type SeedOrg = {
  links: OrganizationLink[];
  name: string;
  accentColor: string;
  logo: SeedImage;
  publicDescription: string;
};

export type SeedMembership = {
  user: SeedUserKey;
  role: MembershipRole;
};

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

export const seedOrg = {
  name: "Wrenfield Commons",
  accentColor: "#0e7490",
  logo: { from: "#0e7490", to: "#22d3ee" },
  publicDescription:
    "A community group in the fictional town of Wrenfield. Tech nights, hands-on workshops, kids' clubs and a seasonal night market, open to everyone.",
  links: [{ id: "website", platform: "website", url: "https://wrenfield.example.org/" }],
} as const satisfies SeedOrg;

export const seedMemberships = [
  { user: "olivia", role: "admin" },
] as const satisfies readonly SeedMembership[];
