import { useSuspenseQuery } from "@tanstack/react-query";
import { Outlet, createFileRoute, useMatches } from "@tanstack/react-router";
import { AuroraCover } from "@/components/public/aurora-cover";
import { coverHeights, washSurfaceClassName } from "@/components/public/public-cover-styles";
import { PublicPage } from "@/components/public/public-page";
import { orgPageQuery } from "@/features/organisation/queries";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_public")({
  loader: async ({ context }) => {
    await context.queryClient.query({ ...orgPageQuery, staleTime: "static" });
  },
  component: PublicRouteLayout,
});

function PublicRouteLayout() {
  const { data: page } = useSuspenseQuery(orgPageQuery);

  const cover = useMatches({
    select: (matches) => matches.findLast((match) => match.staticData.cover)?.staticData.cover,
  });

  const wash = cover === "wash";

  return (
    <PublicPage org={page?.org}>
      <div className={cn("relative min-h-svh", wash && washSurfaceClassName)}>
        <AuroraCover
          accentColor={page?.org.accentColor}
          wash={wash}
          className={
            wash
              ? "fixed inset-x-0 top-0 h-lvh"
              : cn("absolute inset-x-0 top-0", coverHeights[cover ?? "default"])
          }
        />
        <Outlet />
      </div>
    </PublicPage>
  );
}
