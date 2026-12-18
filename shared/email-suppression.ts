import type { Doc } from "@/convex/_generated/dataModel";

/** Stored reason Huia stops emailing an address: a permanent bounce or a spam complaint. */
export type EmailSuppressionReason = Doc<"emailSuppressions">["reason"];

/** Gives the person requesting a send a reason the suppressed address was not emailed. */
export function emailSuppressionMessage(reason: EmailSuppressionReason): string {
  switch (reason) {
    case "hard_bounce":
      return "Email not sent: this address bounced permanently";
    case "complaint":
      return "Email not sent: this address marked an earlier email as spam";
    default: {
      const unknown: never = reason;
      throw new Error(`Unknown email suppression reason: ${String(unknown)}`);
    }
  }
}
