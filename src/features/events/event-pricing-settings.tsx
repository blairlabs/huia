import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Switch } from "@/components/ui/switch";
import { useAutoSave } from "@/components/settings/auto-save-state";
import { AutoSaveNumber } from "@/components/settings/auto-save-controls";
import {
  SettingsGroup,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from "@/components/settings/settings-layout";
import { centsToPrice, NZD_INPUT_FORMAT, priceToCents } from "@/shared/money";
import type { EventDoc } from "@/lib/convex-queries";
import { MIN_CHARGE_CENTS } from "@/shared/limits";
import { PAID_TICKET_PRICE_MESSAGE, paidTicketPriceCentsSchema } from "@/shared/events";
import { schemaValidator } from "@/lib/schema-validator";

const MIN_TICKET_PRICE = centsToPrice(MIN_CHARGE_CENTS);

const validatePaidTicketPrice = schemaValidator(paidTicketPriceCentsSchema);

function TicketPricingSection({ event }: { event: EventDoc }) {
  const update = useMutation(api.events.edit.update);
  const save = useAutoSave();
  const isPaid = event.ticketPriceCents > 0;
  const [wantsPaid, setWantsPaid] = useState(isPaid);
  const showPrice = isPaid || wantsPaid;

  async function togglePaid(next: boolean) {
    setWantsPaid(next);

    if (!next && isPaid) {
      await save(() => update({ eventId: event._id, ticketPriceCents: 0 }), {
        errorLabel: "Could not make tickets free. Try again.",
      });
    }
  }

  return (
    <SettingsSection title="Tickets">
      <SettingsGroup>
        <SettingsRow label="Paid event" htmlFor="paid-event" control="compact">
          <Switch
            id="paid-event"
            checked={showPrice}
            onCheckedChange={(next) => void togglePaid(next)}
          />
        </SettingsRow>
        {showPrice ? (
          <SettingsRow
            label="Ticket price"
            htmlFor="ticket-price"
            control="narrow"
            description={
              isPaid
                ? `In NZD. ${PAID_TICKET_PRICE_MESSAGE}.`
                : `Enter a price to start charging. ${PAID_TICKET_PRICE_MESSAGE}.`
            }
          >
            <AutoSaveNumber
              id="ticket-price"
              value={isPaid ? centsToPrice(event.ticketPriceCents) : null}
              min={MIN_TICKET_PRICE}
              step={0.01}
              format={NZD_INPUT_FORMAT}
              placeholder="$25.00"
              errorLabel="Could not save the ticket price. Try again."
              validate={(value) =>
                value === null
                  ? "Enter a ticket price, or turn paid tickets off."
                  : validatePaidTicketPrice(priceToCents(value))
              }
              onSave={(value) =>
                update({ eventId: event._id, ticketPriceCents: priceToCents(value ?? 0) })
              }
            />
          </SettingsRow>
        ) : null}
      </SettingsGroup>
    </SettingsSection>
  );
}

/** Pricing settings for toggling a paid Event and setting its NZD ticket price; turning paid off saves a zero price. */
export function EventPricingSettings({ event }: { event: EventDoc }) {
  return (
    <SettingsPage title="Pricing" description="What participants pay to register.">
      <TicketPricingSection event={event} />
    </SettingsPage>
  );
}
