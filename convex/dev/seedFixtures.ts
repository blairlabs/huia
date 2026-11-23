import type { OrganizationLink } from "@/shared/organisations";
import type { MembershipRole } from "@/shared/permissions";

export const SEED_USER_KEYS = ["olivia", "sam"] as const;

export type SeedUserKey = (typeof SEED_USER_KEYS)[number];

export type SeedUser = {
  subject: string;
  email: string;
  firstName: string;
  lastName: string;
  avatar?: SeedImage;
};

export type SeedImage = { from: string; to: string };

export type SeedOrg = {
  links: OrganizationLink[];
  name: string;
  accentColor: string;
  icon: SeedImage;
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
    email: "olivia@huia.test",
    firstName: "Olivia",
    lastName: "Owner",
    avatar: { from: "#0e7490", to: "#164e63" },
  },
  sam: {
    subject: "user_01HUIASAM00000000000000000",
    email: "sam@huia.test",
    firstName: "Sam",
    lastName: "Member",
    avatar: { from: "#7c3aed", to: "#f472b6" },
  },
} as const satisfies Record<SeedUserKey, SeedUser>;

export const seedOrg = {
  name: "UOACYS",
  accentColor: "#0e7490",
  icon: { from: "#0e7490", to: "#164e63" },
  logo: { from: "#0e7490", to: "#22d3ee" },
  publicDescription:
    "The University of Auckland Cyber Security Club. Workshops, CTFs, and talks for students who want to break things responsibly.",
  links: [
    { id: "website", platform: "website", url: "https://uoacys.huia.test/" },
    { id: "instagram", platform: "instagram", url: "https://www.instagram.com/uoacys/" },
  ],
} as const satisfies SeedOrg;

export const seedMemberships = [
  { user: "olivia", role: "admin" },
] as const satisfies readonly SeedMembership[];
