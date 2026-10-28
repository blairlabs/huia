import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { DEFAULT_TIME_ZONE } from "@/convex/lib/timeZone";

/**
 * The Organisation's IANA time zone for displayed timestamps. The public page
 * query supplies it because it is also read outside the dashboard, where the
 * signed-in person's membership is not available.
 */
export function useOrgTimeZone(): string {
  const { data } = useQuery(convexQuery(api.organizations.getPublicPage, {}));

  return data?.org.timeZone ?? DEFAULT_TIME_ZONE;
}
