import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/dashboard/events/$event/discounts")({
  beforeLoad: ({ params }) => {
    redirect({
      to: "/dashboard/events/$event/settings/discounts",
      params: { event: params.event },
      replace: true,
      throw: true,
    });
  },
});
