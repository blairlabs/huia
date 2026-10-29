import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { organisationQuery } from "@/lib/convex-queries";

export function useOrg() {
  const { data: isAdminData } = useQuery(convexQuery(api.memberships.current));
  const isAdmin = isAdminData ?? false;
  const { data: org } = useQuery(organisationQuery(isAdmin));

  return { org, isAdmin };
}
