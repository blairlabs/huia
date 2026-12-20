import { toast, toastError } from "@/lib/toast";
import type { OpenClickTabError } from "@/lib/open-click-tab";
import { casesHandled } from "@/shared/defects";

/**
 * Shows the failure toast for an `OpenClickTabError`: `copy.unavailable` when there is no URL to
 * open, and `copy.fallback` for an unexpected load failure without a user-facing message, which is
 * also reported.
 */
export function showOpenClickTabFailure(
  error: OpenClickTabError,
  copy: { readonly unavailable: string; readonly fallback: string },
): void {
  switch (error.reason) {
    case "PopupBlocked":
      toast.error(
        "Your browser blocked the receipt tab. Allow pop-ups for this site, then try again.",
      );
      break;
    case "UrlUnavailable":
      toast.error(copy.unavailable);
      break;
    case "LoadFailed":
      toastError(error.cause, copy.fallback);
      break;
    default:
      casesHandled(error.reason);
  }
}
