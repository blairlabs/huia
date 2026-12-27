import { useSuspenseQuery } from "@tanstack/react-query";
import { Outlet, createFileRoute, useMatches } from "@tanstack/react-router";
import { AuroraCover } from "@/components/public/aurora-cover";
import { coverHeights, prismSurfaceClassName } from "@/components/public/public-cover-styles";
import { PublicPage } from "@/components/public/public-page";
import { orgPageQuery } from "@/features/organization/queries";
import { useLiveAfterHydration } from "@/hooks/use-live-after-hydration";
import { cn } from "@/lib/utils";

/** Public layout route preloading Organisation branding and rendering the animated cover behind public pages. */
export const Route = createFileRoute("/_public")({
  loader: async ({ context }) =>
    await context.queryClient.query({ ...orgPageQuery, staleTime: "static" }),
  component: PublicRouteLayout,
});

function PublicRouteLayout() {
  const { data } = useSuspenseQuery(orgPageQuery);
  const page = useLiveAfterHydration(data, Route.useLoaderData());

  const cover = useMatches({
    select: (matches) => matches.findLast((match) => match.staticData.cover)?.staticData.cover,
  });

  const prism = cover === "prism";

  return (
    <PublicPage org={page?.org}>
      <div className={cn("relative flex min-h-svh flex-col", prism && prismSurfaceClassName)}>
        <AuroraCover
          accentColor={page?.org.accentColor}
          prism={prism}
          className={cn(
            "inset-x-0 top-0",
            prism ? "fixed" : "absolute",
            coverHeights[prism ? "default" : (cover ?? "default")],
          )}
        />
        <Outlet />
      </div>
    </PublicPage>
  );
}
