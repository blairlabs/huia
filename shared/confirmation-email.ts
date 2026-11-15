import type { EmailSuppressionReason } from "@/shared/email-suppression";

export type ConfirmationSendResult =
  | { status: "sent" }
  | { status: "missing" }
  | { status: "suppressed"; reason: EmailSuppressionReason };
