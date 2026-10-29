import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { DiscountCodesTableSkeleton } from "@/components/dashboard/skeletons/discount-codes-table-skeleton";
import { DiscountCodesDataTable } from "@/components/dashboard/discount-codes-data-table";
import { useEvent } from "@/lib/use-event";

export const Route = createFileRoute("/dashboard/events/$event/discounts")({
  component: Discounts,
});

function Discounts() {
  const { eventId, event } = useEvent();

  const { data: codes } = useQuery(convexQuery(api.discountCodes.listForEvent, { eventId }));

  const isLoading = codes === undefined || event === undefined;

  if (isLoading) return <DiscountCodesTableSkeleton />;

  const hasCodes = codes.rows.length > 0;
  const ticketPriceCents = event?.ticketPriceCents ?? 0;

  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Text variant="title">Discount codes</Text>
        <Text variant="muted">
          {ticketPriceCents > 0
            ? "Offer percent, amount, or free ticket codes at checkout."
            : "Set a ticket price in settings before discount codes apply at checkout."}
        </Text>
      </Stack>

      {ticketPriceCents > 0 || hasCodes ? (
        <DiscountCodesDataTable
          eventId={eventId}
          ticketPriceCents={ticketPriceCents}
          list={codes}
        />
      ) : (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>Set a ticket price first</EmptyTitle>
            <EmptyDescription>
              Discount codes apply to paid tickets. Add a price in event settings to enable them.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </Stack>
  );
}
