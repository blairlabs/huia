import { Navigate, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Splash } from "@/components/splash";

export const Route = createFileRoute("/dashboard/")({ component: DashboardIndex });

function DashboardIndex() {
  const orgs = useQuery(api.organizations.listForCurrentUser);
  const isLoading = orgs === undefined;
  const isEmpty = orgs?.length === 0;

  if (isLoading) return <Splash />;
  if (isEmpty) return <Navigate to="/dashboard/new" />;

  return <Navigate to="/dashboard/$org" params={{ org: orgs[0]!.slug }} />;
}
