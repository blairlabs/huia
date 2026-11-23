import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import {
  publicEventAvailability,
  type PublicEventAvailability,
} from "@/features/public-event/public-event";
import { useCheckoutSubmissionKey } from "@/features/registration/use-checkout-submission-key";

export type PublicEvent = NonNullable<FunctionReturnType<typeof api.events.queries.getPublic>>;

export type PublicEventView = {
  readonly publicEvent: PublicEvent;
  readonly availability: PublicEventAvailability;
};

export function publicEventQuery(eventSlug: string, submissionKey?: string) {
  return convexQuery(
    api.events.queries.getPublic,
    submissionKey ? { eventSlug, submissionKey } : { eventSlug },
  );
}

export function previewEventQuery(eventSlug: string, token: string) {
  return convexQuery(api.events.queries.getPreview, { eventSlug, token });
}

export function usePublicEvent(eventSlug: string): PublicEventView | null {
  const submissionKey = useCheckoutSubmissionKey(eventSlug);
  const { data: serverData } = useSuspenseQuery(publicEventQuery(eventSlug));

  const { data, isPlaceholderData } = useQuery({
    ...publicEventQuery(eventSlug, submissionKey),
    placeholderData: serverData,
  });

  const publicEvent = data === undefined ? serverData : data;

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

export function usePreviewEvent(eventSlug: string, token: string): PublicEventView | null {
  const { data: publicEvent } = useSuspenseQuery(previewEventQuery(eventSlug, token));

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
