import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { MembershipRole } from "@/shared/permissions";

/** Capped people list returned by the Access query, including each person's user details and optional Membership. */
export type PeopleList = FunctionReturnType<typeof api.memberships.listPeople>;

/** One person in the Access list with their user details and optional Membership. */
export type Person = PeopleList["rows"][number];

/** Role selectable on the Access screen, where `"none"` means no active Membership. */
export type AccessRoleChoice = MembershipRole | "none";

/** Returns the person's name, falling back to their email when no name is set. */
export function personName(person: Person): string {
  return person.user.name || person.user.email;
}

/** Returns the role of an active Membership, or null when the person has no active access. */
export function activeRole(person: Person): MembershipRole | null {
  return person.membership?.status === "active" ? person.membership.role : null;
}
