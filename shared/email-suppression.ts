import type { Doc } from "@/convex/_generated/dataModel";

export type EmailSuppressionReason = Doc<"emailSuppressions">["reason"];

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
