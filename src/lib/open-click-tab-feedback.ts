import { toast, toastError } from "@/lib/toast";
import type { OpenClickTabError } from "@/lib/open-click-tab";
import { casesHandled } from "@/shared/defects";

/**
 * Shows the failure toast for an `OpenClickTabError`, reporting unexpected load failures and using
 * `fallback` when the underlying cause has no user-facing message.
 */
export function showOpenClickTabFailure(error: OpenClickTabError, fallback: string): void {
  switch (error.reason) {
    case "PopupBlocked":
    case "UrlUnavailable":
      toast.error(error.message);
      break;
    case "LoadFailed":
      toastError(error.cause, fallback);
      break;
    default:
      casesHandled(error.reason);
  }
}
