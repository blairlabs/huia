import { toast } from "sonner";
import { getUserErrorMessage } from "@/lib/errors";

export function toastError(error: unknown, fallback: string) {
  toast.error(getUserErrorMessage(error, fallback));
}
