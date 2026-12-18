import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { countryOrDefault } from "@/shared/phone";

/** Reads the Organisation's configured ISO country code from the public page query, falling back to the app default (`"NZ"`) when unset or unsupported. */
export function useOrgCountry(): string {
  const { data } = useQuery(convexQuery(api.organizations.getPublicPage, {}));

  return countryOrDefault(data?.org.country);
}
