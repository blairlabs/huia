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

/** The Event details a test can change. */
export type TestPublicEventChange = Partial<
  Pick<PublicEvent["event"], "_id" | "slug" | "status" | "isFull">
>;

/** A Public Event page's data for tests, with a text and a checkbox question. */
export function testPublicEvent(event: TestPublicEventChange): PublicEvent {
  return {
    org: {
      _id: asId("org"),
      name: "Wrenfield Commons",
      timeZone: "Pacific/Auckland",
      accentColor: undefined,
      termsUrl: undefined,
      privacyUrl: undefined,
      refundPolicyUrl: undefined,
      links: [],
      iconUrl: null,
    },
    event: { ...TEST_PUBLIC_EVENT, ...event },
    fields: [
      { _id: asId("diet"), label: "Diet", type: "text", required: false, options: [] },
      { _id: asId("photos"), label: "Photos", type: "checkbox", required: false, options: [] },
    ],
  };
}
