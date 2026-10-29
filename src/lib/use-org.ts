import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";

export function useOrg() {
  const { data: isAdminData } = useQuery(convexQuery(api.memberships.current));
  const isAdmin = isAdminData ?? false;
  const { data: org } = useQuery(convexQuery(api.organizations.get, isAdmin ? {} : "skip"));

  return { org, isAdmin };
}
