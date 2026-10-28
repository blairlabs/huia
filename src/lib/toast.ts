import { toast } from "sonner";
import { getUserErrorMessage } from "@/lib/errors";

export function toastError(cause: unknown, fallback: string) {
  toast.error(getUserErrorMessage(cause, fallback));
}
