import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { publicEventAvailability } from "@/features/public-event/public-event";
import type { PublicEventAvailability } from "@/features/public-event/public-event";
import { useLiveAfterHydration } from "@/hooks/use-live-after-hydration";
import { useCheckoutSubmissionKey } from "@/features/registration/use-checkout-submission-key";

/** The Event, Organisation, and Participant Fields returned for a Public Event page. */
export type PublicEvent = NonNullable<FunctionReturnType<typeof api.events.queries.getPublic>>;

/** A loaded Public Event page view with availability for the visitor, which may be provisional until the keyed result arrives. */
export type PublicEventView = {
  readonly publicEvent: PublicEvent;
  readonly availability: PublicEventAvailability;
};

/**
 * Builds the Convex query for a Public Event, optionally passing the visitor's Checkout submission
 * key so it adds the visitor's own Seat holds back to `spotsRemaining`.
 */
export function publicEventQuery(eventSlug: string, submissionKey?: string) {
  return convexQuery(
    api.events.queries.getPublic,
    submissionKey ? { eventSlug, submissionKey } : { eventSlug },
  );
}

/** Builds the preview query for a matching Event slug and preview token. */
export function previewEventQuery(eventSlug: string, token: string) {
  return convexQuery(api.events.queries.getPreview, { eventSlug, token });
}

/**
 * Loads a Public Event and its availability, keeping the server-rendered data as a placeholder
 * (availability may be provisional until the keyed result arrives); returns `null` when the Event
 * is not publicly available. `loaded` is the Event from the route's loader.
 */
export function usePublicEvent(eventSlug: string, loaded: PublicEvent): PublicEventView | null {
  const submissionKey = useCheckoutSubmissionKey(eventSlug);
  const { data: serverData } = useSuspenseQuery(publicEventQuery(eventSlug));

  const { data, isPlaceholderData } = useQuery({
    ...publicEventQuery(eventSlug, submissionKey),
    placeholderData: serverData,
  });

  const publicEvent = useLiveAfterHydration(data === undefined ? serverData : data, loaded);

  if (publicEvent === null) return null;

  return {
    publicEvent,
    availability: publicEventAvailability({
      mode: "public",
      status: publicEvent.event.status,
      spotsRemaining: publicEvent.event.spotsRemaining,
      ownSeatHoldsCounted: submissionKey === undefined || !isPlaceholderData,
    }),
  };
}

/**
 * Loads an Event preview and its preview availability, returning null when the preview is not
 * found. `loaded` is the preview from the route's loader.
 */
export function usePreviewEvent(
  eventSlug: string,
  token: string,
  loaded: PublicEvent,
): PublicEventView | null {
  const { data } = useSuspenseQuery(previewEventQuery(eventSlug, token));
  const publicEvent = useLiveAfterHydration(data, loaded);

  if (publicEvent === null) return null;

  return {
    publicEvent,
    availability: publicEventAvailability({
      mode: "preview",
      status: publicEvent.event.status,
      spotsRemaining: publicEvent.event.spotsRemaining,
      ownSeatHoldsCounted: true,
    }),
  };
}
