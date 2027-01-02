import { useId, useState } from "react";
import { useAction } from "convex/react";
import { InfoIcon } from "lucide-react";
import { Result } from "effect";
import { api } from "@/convex/_generated/api";
import { useTextForm } from "@/components/forms/text-form";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { toastError } from "@/lib/toast";
import { AnimatedHeight } from "@/components/animated-height";
import { Button } from "@/components/ui/button";
import { Fieldset } from "@/components/ui/fieldset";
import { Popover, PopoverDescription, PopoverPopup, PopoverTrigger } from "@/components/ui/popover";
import { WaitlistJoined } from "@/features/public-event/waitlist-joined";
import type { WaitlistEmailTrigger } from "@/features/public-event/waitlist-joined";
import { personSchema } from "@/shared/person";
import { AltchaWidget } from "@/features/verification/altcha-widget";
import { useVerificationCodeRequest } from "@/features/verification/use-verification-code-request";
import type { Verification } from "@/features/verification/use-verification-code-request";
import { showVerificationCodeRequestFailure } from "@/features/verification/verification-code-request-feedback";
import { VerificationCodeStep } from "@/features/verification/verification-code-step";
import { AllowlistRefusalNotice } from "@/features/verification/allowlist-refusal";
import type { NotAllowlisted } from "@/features/verification/allowlist-refusal";
import { submissionRefusalMessage } from "@/features/verification/submission-refusal";
import { parseValidated } from "@/lib/schema-validator";

/** The name and email someone joins the Waitlist with. */
export type WaitlistPerson = { readonly name: string; readonly email: string };

const NOBODY: WaitlistPerson = { name: "", email: "" };

type WaitlistFormState =
  | { kind: "form" }
  | { kind: "code"; name: string; email: string; verificationRequest: string }
  | { kind: "not-allowlisted"; refusal: NotAllowlisted }
  | { kind: "joined"; name: string };

const waitlistHelp = {
  "registration-opens": "We’ll email you when registration opens.",
  "spot-opens": "We’ll email you if a spot opens.",
} as const satisfies Record<WaitlistEmailTrigger, string>;

/**
 * Renders the public Waitlist form using a Verification code and checking the Allowlist when
 * required, choosing its copy for an Event on the Waitlist or an Open Event that is Full.
 * `readInitialPerson` gives the details the form starts with and is read once, when the form mounts.
 */
export function WaitlistForm({
  event,
  emailTrigger,
  confirmationText,
  readInitialPerson,
}: {
  event: string;
  emailTrigger: WaitlistEmailTrigger;
  confirmationText?: string;
  readInitialPerson?: () => WaitlistPerson | undefined;
}) {
  const [initialPerson] = useState(() => readInitialPerson?.() ?? NOBODY);
  const join = useAction(api.waitlist.join);
  const { altchaRef, requestCode } = useVerificationCodeRequest(event);
  const [formState, setFormState] = useState<WaitlistFormState>({ kind: "form" });
  const formId = useId();

  const form = useTextForm({
    defaultValues: initialPerson,
    validators: { onSubmit: personSchema },
    onSubmit: async ({ value }) => {
      try {
        const parsed = parseValidated(personSchema, value);

        const sent = await requestCode(parsed.email);

        if (Result.isFailure(sent)) {
          showVerificationCodeRequestFailure(sent.failure, "Could not send a verification code");

          return;
        }

        setFormState({ kind: "code", name: parsed.name, ...sent.success });
      } catch (cause) {
        toastError(cause, "Could not send a verification code");
      }
    },
  });

  async function joinWithCode(
    person: { name: string; email: string },
    verification: Verification,
  ): Promise<string | null> {
    const result = await join({ eventSlug: event, ...person, ...verification });

    if (result.kind === "not-allowlisted") {
      setFormState({ kind: "not-allowlisted", refusal: result });

      return null;
    }

    if (result.kind !== "joined") return submissionRefusalMessage(result);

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
      <Row gap={1}>
        <Text variant="subheading" as="h2">
          Join the waitlist
        </Text>
        <Popover>
          <PopoverTrigger
            render={<Button aria-label="About the waitlist" size="icon-xs" variant="ghost" />}
          >
            <InfoIcon />
          </PopoverTrigger>
          <PopoverPopup aria-label="About the waitlist" side="top" tooltipStyle>
            <PopoverDescription className="text-xs text-popover-foreground">
              {waitlistHelp[emailTrigger]}
            </PopoverDescription>
          </PopoverPopup>
        </Popover>
      </Row>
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
            onVerify={async (verificationCode) =>
              await joinWithCode(
                { name: formState.name, email: formState.email },
                { verificationCode, verificationRequest: formState.verificationRequest },
              )
            }
            onResend={async () =>
              Result.map(await requestCode(formState.email), (sent) => {
                setFormState((current) =>
                  current === formState ? { ...current, ...sent } : current,
                );
              })
            }
            onChangeEmail={() => setFormState({ kind: "form" })}
          />
        ) : null}
        {formState.kind === "not-allowlisted" ? (
          <AllowlistRefusalNotice
            refusal={formState.refusal}
            onChangeEmail={() => setFormState({ kind: "form" })}
          />
        ) : null}
      </AnimatedHeight>
    </Stack>
  );
}
