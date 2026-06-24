import { useParams } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

export function useOrg() {
  const { org: slug } = useParams({ strict: false }) as { org: string };
  const org = useQuery(api.organizations.getBySlug, { slug });
  const role = useQuery(api.memberships.myRole, org ? { orgId: org._id } : "skip");
  const isOwner = role === "owner";
  return { org, role, isOwner };
}
