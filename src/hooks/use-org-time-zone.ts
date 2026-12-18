import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { DEFAULT_TIME_ZONE } from "@/shared/time-zone";

/** Reads the Organisation's IANA time zone from the public page query, falling back to `DEFAULT_TIME_ZONE` (`"Pacific/Auckland"`) while loading or unset. */
export function useOrgTimeZone(): string {
  const { data } = useQuery(convexQuery(api.organizations.getPublicPage, {}));

  return data?.org.timeZone ?? DEFAULT_TIME_ZONE;
}
