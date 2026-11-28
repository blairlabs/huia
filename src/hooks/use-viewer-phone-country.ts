import { useSyncExternalStore } from "react";
import { FALLBACK_PHONE_COUNTRY, viewerPhoneCountry } from "@/shared/phone";

function subscribeToNothing(): () => void {
  return () => {};
}

export function useViewerPhoneCountry(): string {
  return useSyncExternalStore(subscribeToNothing, viewerPhoneCountry, () => FALLBACK_PHONE_COUNTRY);
}
