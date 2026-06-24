import { Navigate, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { CenteredMessage } from "@/components/primitives";

export const Route = createFileRoute("/dashboard/")({ component: DashboardIndex });

/** Forward to the user's first org, or onboarding if they have none. */
function DashboardIndex() {
  const orgs = useQuery(api.organizations.listForCurrentUser);
  if (orgs === undefined) return <CenteredMessage className="min-h-svh">Loading…</CenteredMessage>;
  if (orgs.length === 0) return <Navigate to="/dashboard/new" />;
  return <Navigate to="/dashboard/$org" params={{ org: orgs[0]!.slug }} />;
}
