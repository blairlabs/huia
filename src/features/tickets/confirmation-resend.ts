import type { ConfirmationSendResult } from "@/shared/confirmation-email";
import { casesHandled } from "@/shared/defects";
import { emailSuppressionMessage } from "@/shared/email-suppression";

const MISSING_TICKET_MESSAGE =
  "We could not find the details for this ticket. Contact the organisation.";

/** Toast notice produced from a Ticket confirmation resend outcome. */
export type ConfirmationResendNotice = {
  readonly kind: "success" | "error";
  readonly message: string;
};

/**
 * Maps a Ticket confirmation resend outcome to the notice shown to the attendee, preserving the
 * suppression reason or missing-ticket explanation for failures.
 */
export function confirmationResendNotice(
  result: ConfirmationSendResult,
  attendeeEmail: string,
): ConfirmationResendNotice {
  switch (result.status) {
    case "sent":
      return { kind: "success", message: `We've emailed your ticket to ${attendeeEmail}.` };
    case "missing":
      return { kind: "error", message: MISSING_TICKET_MESSAGE };
    case "suppressed":
      return { kind: "error", message: emailSuppressionMessage(result.reason) };
    default:
      return casesHandled(result);
  }
}
