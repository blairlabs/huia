import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useAppForm } from "@/components/forms/form";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { toastError } from "@/lib/toast";
import {
  DEFAULT_FULL_WAITLIST_CONFIRMATION_TEXT,
  DEFAULT_WAITLIST_CONFIRMATION_TEXT,
} from "@/shared/events";
import { personSchema } from "@/shared/person";

type WaitlistFormState = { kind: "form" } | { kind: "joined"; name: string };

type WaitlistEmailTrigger = "registration-opens" | "spot-opens";

const waitlistCopy = {
  "registration-opens": {
    intro: "Leave your details and we'll email you when registration opens.",
    confirmation: DEFAULT_WAITLIST_CONFIRMATION_TEXT,
  },
  "spot-opens": {
    intro: "Leave your details and we'll email you if a spot opens.",
    confirmation: DEFAULT_FULL_WAITLIST_CONFIRMATION_TEXT,
  },
} as const satisfies Record<WaitlistEmailTrigger, { intro: string; confirmation: string }>;

export function WaitlistForm({
  event,
  emailTrigger,
  confirmationText,
}: {
  event: string;
  emailTrigger: WaitlistEmailTrigger;
  confirmationText?: string;
}) {
  const copy = waitlistCopy[emailTrigger];
  const join = useMutation(api.waitlist.join);
  const [formState, setFormState] = useState<WaitlistFormState>({ kind: "form" });

  const form = useAppForm({
    defaultValues: { name: "", email: "" },
    validators: { onSubmit: personSchema },
    onSubmit: async ({ value }) => {
      try {
        const parsed = personSchema.parse(value);

        await join({ eventSlug: event, name: parsed.name, email: parsed.email });
        setFormState({ kind: "joined", name: parsed.name });
        form.reset();
      } catch (err) {
        toastError(err, "Could not join waitlist");
      }
    },
  });

  if (formState.kind === "joined") {
    return (
      <Stack
        gap={2}
        className="transition-[opacity,translate] duration-250 ease-out starting:translate-y-1 starting:opacity-0 motion-reduce:starting:translate-y-0"
      >
        <Text variant="subheading" as="h2">
          Thanks, {formState.name}.
        </Text>
        <Text variant="muted">{confirmationText?.trim() || copy.confirmation}</Text>
      </Stack>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit();
      }}
    >
      <Stack gap={4}>
        <Stack gap={1}>
          <Text variant="subheading" as="h2">
            Join the waitlist
          </Text>
          <Text variant="muted">{copy.intro}</Text>
        </Stack>
        <form.AppField name="name">
          {(field) => <field.TextField label="Name" autoComplete="name" required />}
        </form.AppField>
        <form.AppField name="email">
          {(field) => <field.TextField label="Email" type="email" autoComplete="email" required />}
        </form.AppField>
        <form.AppForm>
          <form.SubmitButton size="lg" className="w-full" pendingLabel="Joining…">
            Join waitlist
          </form.SubmitButton>
        </form.AppForm>
      </Stack>
    </form>
  );
}
