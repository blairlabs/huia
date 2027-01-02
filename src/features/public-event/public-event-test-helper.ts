import type { PublicEvent } from "@/features/public-event/use-public-event";
import { asId } from "@/shared/ids";

/** An open Public Event for tests, with every optional detail left out. */
export const TEST_PUBLIC_EVENT: PublicEvent["event"] = {
  _id: asId<"events">("event"),
  name: "Workshop",
  slug: "workshop",
  status: "open",
  ticketPriceCents: 2_500,
  isFull: false,
  imageUrl: null,
  imageSrcSet: null,
  startDate: undefined,
  endDate: undefined,
  startTime: undefined,
  endTime: undefined,
  description: undefined,
  location: undefined,
  latitude: undefined,
  longitude: undefined,
  contactEmail: undefined,
  waitlistConfirmationText: undefined,
};
