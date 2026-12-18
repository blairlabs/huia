import type { EmailSuppressionReason } from "@/shared/email-suppression";

/** Distinguishes queued email from direct handoff or local capture; neither promises delivery. */
export type EmailHandoff = "queued" | "sent";

/** Reports a confirmation email handoff, missing confirmation data, or address suppression. */
export type ConfirmationSendResult =
  | { status: "sent"; handoff: EmailHandoff }
  | { status: "missing" }
  | { status: "suppressed"; reason: EmailSuppressionReason };
