import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { isEventFullForVisitor } from "@/features/public-event/public-event";
import { useCheckoutSubmissionKey } from "@/features/registration/use-checkout-submission-key";

export type PublicEvent = NonNullable<FunctionReturnType<typeof api.events.getPublic>>;

export function publicEventQuery(eventSlug: string, submissionKey?: string) {
  return convexQuery(
    api.events.getPublic,
    submissionKey ? { eventSlug, submissionKey } : { eventSlug },
  );
}

export function previewEventQuery(eventSlug: string, token: string) {
  return convexQuery(api.events.getPreview, { eventSlug, token });
}

export function usePublicEvent(eventSlug: string) {
  const submissionKey = useCheckoutSubmissionKey(eventSlug);
  const { data: serverData } = useSuspenseQuery(publicEventQuery(eventSlug));

  const { data, isPlaceholderData } = useQuery({
    ...publicEventQuery(eventSlug, submissionKey),
    placeholderData: serverData,
  });

  const publicEvent = data === undefined ? serverData : data;

  return {
    publicEvent,
    isFull:
      publicEvent !== null &&
      isEventFullForVisitor({
        spotsRemaining: publicEvent.event.spotsRemaining,
        hasSubmissionKey: submissionKey !== undefined,
        keyedResultPending: isPlaceholderData,
      }),
  };
}

export function usePreviewEvent(eventSlug: string, token: string) {
  const { data: publicEvent } = useSuspenseQuery(previewEventQuery(eventSlug, token));

  return {
    publicEvent,
    isFull:
      publicEvent !== null &&
      isEventFullForVisitor({
        spotsRemaining: publicEvent.event.spotsRemaining,
        hasSubmissionKey: false,
        keyedResultPending: false,
      }),
  };
}
