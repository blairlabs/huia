import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { phoneCountryOrDefault } from "@/shared/phone";

export function useOrgPhoneCountry(): string {
  const { data } = useQuery(convexQuery(api.organizations.getPublicPage, {}));

  return phoneCountryOrDefault(data?.org.phoneCountry);
}
