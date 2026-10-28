import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";

/**
 * The signed-in person's role in the one organisation, and the organisation's settings. `org`
 * is skipped until the caller is an admin, so a person without access never
 * hits the membership-gated query.
 */
export function useOrg() {
  const { data: role } = useQuery(convexQuery(api.memberships.current));
  const isAdmin = role === "admin";
  const { data: org } = useQuery(convexQuery(api.organizations.get, isAdmin ? {} : "skip"));

  return { org, role, isAdmin };
}
