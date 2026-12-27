import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import {
  DEFAULT_FULL_WAITLIST_CONFIRMATION_TEXT,
  DEFAULT_WAITLIST_CONFIRMATION_TEXT,
} from "@/shared/events";

/** Reason the Waitlist emails people: Registration opened, or a spot opened on a Full Event. */
export type WaitlistEmailTrigger = "registration-opens" | "spot-opens";

const defaultConfirmation = {
  "registration-opens": DEFAULT_WAITLIST_CONFIRMATION_TEXT,
  "spot-opens": DEFAULT_FULL_WAITLIST_CONFIRMATION_TEXT,
} as const satisfies Record<WaitlistEmailTrigger, string>;

/**
 * Shows the waitlist confirmation for a named person, using `confirmationText` when non-blank and
 * otherwise the default copy for `emailTrigger`.
 */
export function WaitlistJoined({
  name,
  emailTrigger,
  confirmationText,
}: {
  name: string;
  emailTrigger: WaitlistEmailTrigger;
  confirmationText?: string;
}) {
  return (
    <Stack gap={2} className="step-enter">
      <Text variant="subheading" as="h2">
        Thanks, {name}.
      </Text>
      <Text variant="muted">{confirmationText?.trim() || defaultConfirmation[emailTrigger]}</Text>
    </Stack>
  );
}
