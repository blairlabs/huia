import type { EmailSuppressionReason } from "@/shared/email-suppression";

export type EmailHandoff = "queued" | "sent";

export type ConfirmationSendResult =
  | { status: "sent"; handoff: EmailHandoff }
  | { status: "missing" }
  | { status: "suppressed"; reason: EmailSuppressionReason };
