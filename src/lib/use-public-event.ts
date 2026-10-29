import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { useCheckoutSubmissionKey } from "@/lib/use-checkout-submission-key";

export function publicEventQuery(eventSlug: string, submissionKey?: string) {
  return convexQuery(
    api.events.getPublic,
    submissionKey ? { eventSlug, submissionKey } : { eventSlug },
  );
}

export function usePublicEvent(eventSlug: string) {
  const submissionKey = useCheckoutSubmissionKey(eventSlug);
  const { data: serverData } = useSuspenseQuery(publicEventQuery(eventSlug));

  const { data } = useQuery({
    ...publicEventQuery(eventSlug, submissionKey),
    placeholderData: serverData,
  });

  return data === undefined ? serverData : data;
}
