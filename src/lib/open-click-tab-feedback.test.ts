import { afterEach, expect, test, vi } from "vite-plus/test";
import { toastManager } from "@/components/ui/toast";
import { OpenClickTabError } from "@/lib/open-click-tab";
import { showOpenClickTabFailure } from "@/lib/open-click-tab-feedback";

afterEach(() => {
  vi.restoreAllMocks();
});

const copy = {
  unavailable: "Stripe has no receipt for this payment. Contact the organisation.",
  fallback: "Could not open the payment receipt",
};

test.each([
  {
    reason: "PopupBlocked" as const,
    title: "Your browser blocked the receipt tab. Allow pop-ups for this site, then try again.",
  },
  { reason: "UrlUnavailable" as const, title: copy.unavailable },
])("a $reason failure shows its copy, not the diagnostic", ({ reason, title }) => {
  const add = vi.spyOn(toastManager, "add").mockReturnValue("toast-id");

  showOpenClickTabFailure(
    new OpenClickTabError({
      operation: "openUrlInClickTab",
      reason,
      message: "Diagnostic message",
    }),
    copy,
  );

  expect(add).toHaveBeenCalledExactlyOnceWith({ title, type: "error" });
});
