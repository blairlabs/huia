import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { MembershipRole } from "@/shared/permissions";

export type PeopleList = FunctionReturnType<typeof api.memberships.listPeople>;

export type Person = PeopleList["rows"][number];

export type AccessRoleChoice = MembershipRole | "none";

export function personName(person: Person): string {
  return person.user.name || person.user.email;
}

export function activeRole(person: Person): MembershipRole | null {
  return person.membership?.status === "active" ? person.membership.role : null;
}
