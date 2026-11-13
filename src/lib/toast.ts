import { toastManager } from "@/components/ui/toast";
import { getUserErrorMessage } from "@/lib/errors";

type ToastType = "success" | "error" | "info" | "warning";

function show(type: ToastType) {
  return (title: string) => {
    toastManager.add({ title, type });
  };
}

export const toast = {
  success: show("success"),
  error: show("error"),
  info: show("info"),
  warning: show("warning"),
};

export function toastError(cause: unknown, fallback: string) {
  toast.error(getUserErrorMessage(cause, fallback));
}
