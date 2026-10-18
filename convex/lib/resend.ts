import { Resend } from "@convex-dev/resend";
import { components, internal } from "../_generated/api";

// The single send path for all email. The Resend component queues, batches,
// rate-limits and retries sends, and dedupes on `idempotencyKey`. Resend
// webhook events (routed in http.ts) drive `onEmailEvent`, which records
// delivery outcomes on campaign deliveries.
export const resend: Resend = new Resend(components.resend, {
  testMode: false,
  onEmailEvent: internal.communicationsDispatch.handleEmailEvent,
});

export function isResendConfigured(): boolean {
  if (process.env.RESEND_API_KEY) return true;
  console.warn("RESEND_API_KEY not set; skipping email");
  return false;
}

export function getEmailFromAddress(): string {
  return process.env.EMAIL_FROM ?? "tickets@events.local";
}
