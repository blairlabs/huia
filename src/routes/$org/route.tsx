import { Outlet, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { orgAccentCss } from "@/lib/org-accent";

export const Route = createFileRoute("/$org")({ component: PublicOrgLayout });

function PublicOrgLayout() {
  const { org: slug } = Route.useParams();
  const org = useQuery(api.organizations.getBySlug, { slug });
  const css = org ? orgAccentCss(org) : null;

  return (
    <div data-org-accent>
      {css ? <style>{css}</style> : null}
      <Outlet />
    </div>
  );
}
