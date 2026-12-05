import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { countryOrDefault } from "@/shared/phone";

export function useOrgCountry(): string {
  const { data } = useQuery(convexQuery(api.organizations.getPublicPage, {}));

  return countryOrDefault(data?.org.country);
}
