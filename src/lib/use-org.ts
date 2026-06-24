import { useParams } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

/** Resolve the org from the `:org` route slug, plus the caller's role. */
export function useOrg() {
  const { org: slug } = useParams({ strict: false }) as { org: string };
  const org = useQuery(api.organizations.getBySlug, { slug });
  const role = useQuery(api.memberships.myRole, org ? { orgId: org._id } : "skip");
  return { org, role, isOwner: role === "owner" };
}
