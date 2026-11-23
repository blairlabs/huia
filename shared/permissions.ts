import { v, type Validator } from "convex/values";

export const MEMBERSHIP_ROLES = ["admin", "helper"] as const;

export type MembershipRole = (typeof MEMBERSHIP_ROLES)[number];

export const membershipRoleValidator = v.union(v.literal("admin"), v.literal("helper"));

export const PERMISSIONS = [
  "org:read",
  "org:manage",
  "access:manage",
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
  "printables:manage",
  "check-in:read",
  "check-in:perform",
  "check-in:undo",
  "badges:reprint",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const HELPER_PERMISSIONS = [
  "org:read",
  "events:read",
  "check-in:read",
  "check-in:perform",
  "check-in:undo",
  "badges:reprint",
] as const satisfies readonly Permission[];

export const ROLE_PERMISSIONS = {
  admin: PERMISSIONS,
  helper: HELPER_PERMISSIONS,
} as const satisfies Record<MembershipRole, readonly Permission[]>;

const ROLE_PERMISSION_SETS: Record<MembershipRole, ReadonlySet<Permission>> = {
  admin: new Set<Permission>(ROLE_PERMISSIONS.admin),
  helper: new Set<Permission>(ROLE_PERMISSIONS.helper),
};

export const permissionValidator = v.union(
  v.literal("org:read"),
  v.literal("org:manage"),
  v.literal("access:manage"),
  v.literal("allowlist:manage"),
  v.literal("notifications:manage"),
  v.literal("analytics:read"),
  v.literal("events:read"),
  v.literal("events:read-drafts"),
  v.literal("events:manage"),
  v.literal("participants:read"),
  v.literal("participants:manage"),
  v.literal("payments:read"),
  v.literal("waitlist:manage"),
  v.literal("discounts:manage"),
  v.literal("campaigns:manage"),
  v.literal("printables:manage"),
  v.literal("check-in:read"),
  v.literal("check-in:perform"),
  v.literal("check-in:undo"),
  v.literal("badges:reprint"),
) satisfies Validator<Permission, "required", string>;

export type CurrentAccess =
  | { readonly kind: "none" }
  | { readonly kind: "member"; readonly role: MembershipRole };

export const currentAccessValidator = v.union(
  v.object({ kind: v.literal("none") }),
  v.object({ kind: v.literal("member"), role: membershipRoleValidator }),
) satisfies Validator<CurrentAccess, "required", string>;

export function hasPermission(role: MembershipRole, permission: Permission): boolean {
  return ROLE_PERMISSION_SETS[role].has(permission);
}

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

export function membershipRoleLabel(role: MembershipRole): string {
  return ROLE_LABELS[role];
}
