import { TicketPercentIcon } from "lucide-react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { Stack } from "@/components/layout";
import { PageLoading } from "@/components/page-loading";
import { RouteErrorScreen } from "@/components/route-error";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/text";
import { DiscountCodesDataTable } from "@/features/discount-codes/discount-codes-table";
import { eventByIdQuery } from "@/lib/convex-queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";
import { asId } from "@/lib/ids";
import { useEvent } from "@/lib/use-event";
import { EmptyState } from "@/components/empty-state";

export const Route = createFileRoute("/dashboard/events/$event/settings/discounts")({
  codeSplitGroupings: [["component"]],
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        const eventId = asId<"events">(args.params.event);

        await Promise.all([
          query(eventByIdQuery(eventId)),
          query(convexQuery(api.discountCodes.listForEvent, { eventId })),
        ]);
      }),
  },
  errorComponent: RouteErrorScreen,
  component: Discounts,
});

function Discounts() {
  const { eventId, event } = useEvent();

  const { data: codes } = useQuery(convexQuery(api.discountCodes.listForEvent, { eventId }));

  const isLoading = codes === undefined || event === undefined;

  if (isLoading) return <PageLoading label="Loading discount codes" />;

  const hasCodes = codes.rows.length > 0;
  const ticketPriceCents = event?.ticketPriceCents ?? 0;

  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Text variant="title">Discount codes</Text>
        <Text variant="muted">Offer percent, amount, or free ticket codes at checkout.</Text>
      </Stack>

      {ticketPriceCents > 0 || hasCodes ? (
        <DiscountCodesDataTable
          eventId={eventId}
          ticketPriceCents={ticketPriceCents}
          list={codes}
        />
      ) : (
        <EmptyState
          bordered
          icon={TicketPercentIcon}
          title="Set a ticket price first"
          description="Discount codes apply to paid tickets. Add a price in event settings to enable them."
          action={
            <Button
              size="sm"
              variant="outline"
              render={
                <Link to="/dashboard/events/$event/settings/pricing" params={{ event: eventId }} />
              }
            >
              Set a price
            </Button>
          }
        />
      )}
    </Stack>
  );
}
