import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { organizationQuery } from "@/lib/convex-queries";
import { accessHasPermission } from "@/shared/permissions";
import type { MembershipRole, Permission } from "@/shared/permissions";

/**
 * Subscribe to the current person's Membership access and the Organisation document when they have an active Membership.
 *
 * @returns Organisation record, raw access state, active `MembershipRole` or `null`, permission predicate `can`, and `isAdmin` flag.
 */
export function useOrg() {
  const { data: access } = useQuery(convexQuery(api.memberships.current));
  const hasMemberAccess = access?.kind === "member";
  const role: MembershipRole | null = access?.kind === "member" ? access.role : null;

  const can = useCallback(
    (permission: Permission): boolean => accessHasPermission(access, permission),
    [access],
  );

  const isAdmin = accessHasPermission(access, "org:manage");
  const { data: org } = useQuery(organizationQuery(hasMemberAccess));

  return {
    org,
    access,
    role,
    can,
    isAdmin,
  };
}

/** The Organisation record `useOrg` returns once it has loaded. */
export type Org = NonNullable<ReturnType<typeof useOrg>["org"]>;
