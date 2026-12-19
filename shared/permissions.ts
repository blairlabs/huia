import { v } from "convex/values";
import type { Validator } from "convex/values";

/** Assignable Organisation Membership roles, excluding no access. */
export const MEMBERSHIP_ROLES = ["admin", "helper"] as const;

/** Role assigned to a Membership, independently of whether that Membership is active. */
export type MembershipRole = (typeof MEMBERSHIP_ROLES)[number];

/** Validates stored or submitted Membership role keys, not display labels or a no-access state. */
export const membershipRoleValidator = v.union(v.literal("admin"), v.literal("helper"));

/** Complete list of Membership permissions, all granted to Admins. */
export const PERMISSIONS = [
  "org:read",
  "org:manage",
  "access:manage",
  "audit-log:read",
  "allowlist:manage",
  "notifications:manage",
  "analytics:read",
  "events:read",
  "events:read-drafts",
  "events:manage",
  "participants:read",
  "participants:manage",
  "payments:read",
  "waitlist:manage",
  "discounts:manage",
  "campaigns:manage",
  "badges:manage",
  "check-in:read",
  "check-in:perform",
  "check-in:undo",
  "badges:reprint",
] as const;

/** Key for a Membership capability, with separate keys for ordinary Event reads and Draft reads. */
export type Permission = (typeof PERMISSIONS)[number];

const HELPER_PERMISSIONS = [
  "org:read",
  "events:read",
  "check-in:read",
  "check-in:perform",
  "check-in:undo",
  "badges:reprint",
] as const satisfies readonly Permission[];

/** Gives Admins every permission and limits Helpers to Organisation and non-Draft Event reads, Check-in and Badge reprints. */
export const ROLE_PERMISSIONS = {
  admin: PERMISSIONS,
  helper: HELPER_PERMISSIONS,
} as const satisfies Record<MembershipRole, readonly Permission[]>;

const ROLE_PERMISSION_SETS: Record<MembershipRole, ReadonlySet<Permission>> = {
  admin: new Set<Permission>(ROLE_PERMISSIONS.admin),
  helper: new Set<Permission>(ROLE_PERMISSIONS.helper),
};

/** Validates keys against the full permission list without checking whether a role grants them. */
export const permissionValidator = v.union(
  ...PERMISSIONS.map((permission) => v.literal(permission)),
) satisfies Validator<Permission, "required", string>;

/** Current Organisation access, carrying a role only when the person has an active Membership. */
export type CurrentAccess =
  | { readonly kind: "none" }
  | { readonly kind: "member"; readonly role: MembershipRole };

/** Validates the Membership query result, which represents no access explicitly rather than as null. */
export const currentAccessValidator = v.union(
  v.object({ kind: v.literal("none") }),
  v.object({ kind: v.literal("member"), role: membershipRoleValidator }),
) satisfies Validator<CurrentAccess, "required", string>;

/** Checks what a role grants without checking whether the caller has an active Membership. */
export function hasPermission(role: MembershipRole, permission: Permission): boolean {
  return ROLE_PERMISSION_SETS[role].has(permission);
}

/** Checks the current Membership's grant and denies access when the access result is absent or `none`. */
export function accessHasPermission(
  access: CurrentAccess | null | undefined,
  permission: Permission,
): boolean {
  if (!access || access.kind !== "member") return false;

  return hasPermission(access.role, permission);
}

const ROLE_LABELS: Record<MembershipRole, string> = {
  admin: "Admin",
  helper: "Helper",
};

/** Returns the display label for a Membership role key. */
export function membershipRoleLabel(role: MembershipRole): string {
  return ROLE_LABELS[role];
}
