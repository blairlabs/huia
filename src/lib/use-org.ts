import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { organizationQuery } from "@/lib/convex-queries";
import { accessHasPermission, type MembershipRole, type Permission } from "@/shared/permissions";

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
