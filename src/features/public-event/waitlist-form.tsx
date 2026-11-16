import { useId, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useAppForm } from "@/components/forms/form";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { toastError } from "@/lib/toast";
import { AnimatedHeight } from "@/components/animated-height";
import { Fieldset } from "@/components/ui/fieldset";
import {
  DEFAULT_FULL_WAITLIST_CONFIRMATION_TEXT,
  DEFAULT_WAITLIST_CONFIRMATION_TEXT,
} from "@/shared/events";
import { personSchema } from "@/shared/person";
import { AltchaWidget } from "@/features/verification/altcha-widget";
import { useVerificationCodeRequest } from "@/features/verification/use-verification-code-request";
import { VerificationCodeStep } from "@/features/verification/verification-code-step";

type WaitlistFormState =
  | { kind: "form" }
  | { kind: "code"; name: string; email: string }
  | { kind: "joined"; name: string };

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
      <Text variant="muted">
        {confirmationText?.trim() || waitlistCopy[emailTrigger].confirmation}
      </Text>
    </Stack>
  );
}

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
  const { altchaRef, requestCode } = useVerificationCodeRequest(event);
  const [formState, setFormState] = useState<WaitlistFormState>({ kind: "form" });
  const formId = useId();

  const form = useAppForm({
    defaultValues: { name: "", email: "" },
    validators: { onSubmit: personSchema },
    onSubmit: async ({ value }) => {
      try {
        const parsed = personSchema.parse(value);

        setFormState({ kind: "code", name: parsed.name, email: await requestCode(parsed.email) });
      } catch (err) {
        toastError(err, "Could not send a Verification code");
      }
    },
  });

  async function joinWithCode(
    person: { name: string; email: string },
    verificationCode: string,
  ): Promise<string | null> {
    const result = await join({ eventSlug: event, ...person, verificationCode });

    if (result.kind === "code-rejected") return result.message;

    setFormState({ kind: "joined", name: person.name });
    form.reset();

    return null;
  }

  if (formState.kind === "joined") {
    return (
      <WaitlistJoined
        name={formState.name}
        emailTrigger={emailTrigger}
        confirmationText={confirmationText}
      />
    );
  }

  return (
    <Stack gap={4}>
      <Stack gap={1}>
        <Text variant="subheading" as="h2">
          Join the waitlist
        </Text>
        <Text variant="muted">{copy.intro}</Text>
      </Stack>
      <form
        id={formId}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
      >
        <Fieldset disabled={formState.kind !== "form"} className="min-w-0">
          <Stack gap={4}>
            <form.AppField name="name">
              {(field) => <field.TextField label="Name" autoComplete="name" required />}
            </form.AppField>
            <form.AppField name="email">
              {(field) => (
                <field.TextField label="Email" type="email" autoComplete="email" required />
              )}
            </form.AppField>
          </Stack>
        </Fieldset>
      </form>
      <AnimatedHeight>
        <Stack gap={4} hidden={formState.kind !== "form"}>
          <AltchaWidget ref={altchaRef} form={formId} />
          <form.AppForm>
            <form.SubmitButton
              form={formId}
              size="lg"
              className="w-full"
              pendingLabel="Sending code…"
            >
              Join waitlist
            </form.SubmitButton>
          </form.AppForm>
        </Stack>
        {formState.kind === "code" ? (
          <VerificationCodeStep
            email={formState.email}
            onVerify={async (code) =>
              await joinWithCode({ name: formState.name, email: formState.email }, code)
            }
            onResend={async () => {
              await requestCode(formState.email);
            }}
            onChangeEmail={() => setFormState({ kind: "form" })}
          />
        ) : null}
      </AnimatedHeight>
    </Stack>
  );
}
