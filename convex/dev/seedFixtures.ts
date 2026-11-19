import type { OrganizationLink } from "@/shared/organisations";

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
};

export const seedUsers = {
  olivia: {
    subject: "user_01TRESTLEOLIVIA00000000000",
    email: "olivia@trestle.test",
    firstName: "Olivia",
    lastName: "Owner",
    avatar: { from: "#0e7490", to: "#164e63" },
  },
  sam: {
    subject: "user_01TRESTLESAM00000000000000",
    email: "sam@trestle.test",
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
    { id: "website", platform: "website", url: "https://uoacys.trestle.test/" },
    { id: "instagram", platform: "instagram", url: "https://www.instagram.com/uoacys/" },
  ],
} as const satisfies SeedOrg;

export const seedMemberships = [{ user: "olivia" }] as const satisfies readonly SeedMembership[];
