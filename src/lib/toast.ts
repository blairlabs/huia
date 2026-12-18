import { toastManager } from "@/components/ui/toast";
import { getUserErrorMessage } from "@/lib/errors";
import { reportUnexpectedError } from "@/lib/error-tracking";

type ToastType = "success" | "error" | "info" | "warning";

function show(type: ToastType) {
  return (title: string) => {
    toastManager.add({ title, type });
  };
}

/** Imperative helpers to enqueue `success`, `error`, `info`, or `warning` UI toasts by title. */
export const toast = {
  success: show("success"),
  error: show("error"),
  info: show("info"),
  warning: show("warning"),
};

/**
 * Report an unexpected error to tracking and display a user-facing error toast.
 *
 * @param cause - Thrown error or rejection value; Convex user-facing messages take precedence over `fallback`.
 * @param fallback - Copy shown when `cause` carries no user-facing Convex message.
 */
export function toastError(cause: unknown, fallback: string) {
  reportUnexpectedError(cause);
  toast.error(getUserErrorMessage(cause, fallback));
}

/**
 * Bind a promise to loading, success, and error UI toasts while forwarding unexpected rejections to error tracking.
 *
 * @template T - Resolved value type of the tracked promise.
 * @param promise - Async operation to observe.
 * @param messages - Copy for the loading state, a formatter for the resolved value, and a fallback error message.
 * @returns The original promise result or rejection.
 */
export function toastPromise<T>(
  promise: Promise<T>,
  messages: { loading: string; success: (value: T) => string; error: string },
): Promise<T> {
  return toastManager.promise(promise, {
    loading: { title: messages.loading, type: "loading" },
    success: (value) => ({ title: messages.success(value), type: "success" }),
    error: (cause: unknown) => {
      reportUnexpectedError(cause);

      return { title: getUserErrorMessage(cause, messages.error), type: "error" };
    },
  });
}
