import { useEffect, useId, useRef, useState, type MouseEventHandler } from "react";
import { useNavigate } from "@tanstack/react-router";
import type { AnyFormApi } from "@tanstack/react-form";
import { useAction } from "convex/react";
import type { FunctionArgs } from "convex/server";
import { ArrowLeftIcon } from "lucide-react";
import { toast, toastError } from "@/lib/toast";
import { z } from "zod";
import { revalidateAfterFailedSubmit, useAppForm, withForm } from "@/components/forms/form";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Fieldset } from "@/components/ui/fieldset";
import { AnimatedHeight } from "@/components/animated-height";
import { api } from "@/convex/_generated/api";
import { formatTicketPrice } from "@/shared/money";
import { personEmailSchema, personNameSchema } from "@/shared/person";
import {
  isSelectAnswer,
  participantAnswersSchema,
  selectAnswerLabel,
  validateParticipantAnswers,
} from "@/shared/participant-answers";
import {
  clearCheckoutAttempt,
  currentCheckoutAttempt,
  saveCheckoutAttempt,
} from "@/features/registration/checkout-attempt";
import type { PublicEvent } from "@/features/public-event/use-public-event";
import { WaitlistJoined } from "@/features/public-event/waitlist-form";
import { AltchaWidget } from "@/features/verification/altcha-widget";
import {
  useVerificationCodeRequest,
  type Verification,
} from "@/features/verification/use-verification-code-request";
import { VerificationCodeStep } from "@/features/verification/verification-code-step";
import {
  AllowlistRefusalNotice,
  type NotAllowlisted,
} from "@/features/verification/allowlist-refusal";
import { submissionRefusalMessage } from "@/features/verification/submission-refusal";
import type { AllowlistRefusal } from "@/shared/allowlist";
import { activeParticipantFieldOptions } from "@/shared/participant-fields";

type RegisterArgs = FunctionArgs<typeof api.registrations.register>;

type RegistrationFormValues = Pick<RegisterArgs, "attendeeName" | "attendeeEmail" | "answers"> & {
  discountCode: string;
};

type AnswerValue = RegisterArgs["answers"][string];

type RegistrationField = PublicEvent["fields"][number];

type RegistrationStep =
  | { kind: "details" }
  | { kind: "code"; email: string; verificationRequest: string }
  | { kind: "already-registered"; email: string; verification: Verification }
  | { kind: "full"; name: string; email: string; verification: Verification }
  | { kind: "not-allowlisted"; refusal: NotAllowlisted }
  | { kind: "joined-waitlist"; name: string };

type VerifiedOutcome =
  | { kind: "code-rejected"; message: string }
  | AllowlistRefusal
  | { kind: "already-registered" }
  | { kind: "full" };

const resendTicketLabel = {
  idle: "Resend my ticket",
  sending: "Sending…",
  sent: "Ticket sent",
} as const;

function AlreadyRegistered({
  eventSlug,
  email,
  verification,
}: {
  eventSlug: string;
  email: string;
  verification: Verification;
}) {
  const resendTicket = useAction(api.registrations.resendTicketWithCode);
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");

  async function resend() {
    setState("sending");

    try {
      const result = await resendTicket({ eventSlug, email, ...verification });

      if (result.kind === "code-rejected") {
        toast.error(result.message);
        setState("idle");

        return;
      }

      setState("sent");
    } catch (err) {
      toastError(err, "Could not email your ticket");
      setState("idle");
    }
  }

  return (
    <Stack gap={3} className="step-enter">
      <Alert variant="info">
        <AlertTitle>You're already registered</AlertTitle>
        <AlertDescription>
          {state === "sent"
            ? `We've emailed your ticket to ${email}.`
            : `${email} already has a ticket for this event.`}
        </AlertDescription>
      </Alert>
      <Button
        size="lg"
        className="w-full"
        disabled={state !== "idle"}
        onClick={() => void resend()}
      >
        {resendTicketLabel[state]}
      </Button>
    </Stack>
  );
}

function FullAfterVerification({
  eventSlug,
  name,
  email,
  verification,
  onJoined,
  onNotAllowlisted,
}: {
  eventSlug: string;
  name: string;
  email: string;
  verification: Verification;
  onJoined: () => void;
  onNotAllowlisted: (refusal: NotAllowlisted) => void;
}) {
  const join = useAction(api.waitlist.join);
  const [joining, setJoining] = useState(false);

  async function joinWaitlist() {
    setJoining(true);

    try {
      const result = await join({ eventSlug, name, email, ...verification });

      switch (result.kind) {
        case "joined":
          onJoined();
          break;
        case "not-allowlisted":
          onNotAllowlisted(result);
          break;
        default:
          toast.error(submissionRefusalMessage(result));
      }
    } catch (err) {
      toastError(err, "Could not join waitlist");
    } finally {
      setJoining(false);
    }
  }

  return (
    <Stack gap={3} className="step-enter">
      <Alert variant="warning">
        <AlertTitle>This event is full</AlertTitle>
        <AlertDescription>
          The last spot was taken while you were verifying your email.
        </AlertDescription>
      </Alert>
      <Button size="lg" className="w-full" disabled={joining} onClick={() => void joinWaitlist()}>
        {joining ? "Joining…" : "Join the waitlist"}
      </Button>
    </Stack>
  );
}

const DISCOUNT_CODE_INPUT_ID = "discount-code";

function setDiscountCodeRefusal(form: AnyFormApi, message: string | undefined) {
  form.setFieldMeta("discountCode", (meta) => ({
    ...meta,
    isTouched: true,
    errorMap: { ...meta.errorMap, onServer: message },
  }));
}

function focusDiscountCode() {
  requestAnimationFrame(() => {
    document.querySelector<HTMLInputElement>(`#${DISCOUNT_CODE_INPUT_ID}`)?.focus();
  });
}

function refuseDiscountCode(form: AnyFormApi, message: string) {
  setDiscountCodeRefusal(form, message);
  focusDiscountCode();
}

async function resendCode(form: AnyFormApi, request: () => Promise<void>) {
  await request();
  setDiscountCodeRefusal(form, undefined);
}

function focusRefusedDiscountCode(form: AnyFormApi): boolean {
  const refused = Boolean(form.getFieldMeta("discountCode")?.errorMap.onServer);

  if (refused) focusDiscountCode();

  return refused;
}

const NO_ANSWERS: RegistrationFormValues["answers"] = {};

const EMPTY_REGISTRATION: RegistrationFormValues = {
  attendeeName: "",
  attendeeEmail: "",
  answers: NO_ANSWERS,
  discountCode: "",
};

const NO_FIELDS: RegistrationField[] = [];

const ParticipantAnswerFields = withForm({
  defaultValues: EMPTY_REGISTRATION,
  props: { fields: NO_FIELDS, keptAnswers: NO_ANSWERS },
  render: function ParticipantAnswerFieldsRender({ form, fields, keptAnswers }) {
    return (
      <>
        {fields.map((participantField) => {
          // SAFETY: The field id is a Convex id, so the path is always an answers path.
          const fieldName = `answers.${participantField._id}` as `answers.${string}`;
          const id = `field-${participantField._id}`;

          return (
            <form.AppField key={participantField._id} name={fieldName}>
              {(field) => {
                switch (participantField.type) {
                  case "text":
                    return (
                      <field.TextField
                        id={id}
                        label={participantField.label}
                        required={participantField.required}
                      />
                    );
                  case "textarea":
                    return (
                      <field.TextareaField
                        id={id}
                        label={participantField.label}
                        required={participantField.required}
                      />
                    );
                  case "select": {
                    const active = activeParticipantFieldOptions(participantField.options);

                    const selected = isSelectAnswer(field.state.value)
                      ? field.state.value
                      : undefined;

                    const kept = keptAnswers[participantField._id];

                    const keptRemoved =
                      selected &&
                      isSelectAnswer(kept) &&
                      kept.optionId === selected.optionId &&
                      !active.some((option) => option.id === selected.optionId);

                    const removedLabel = selected
                      ? selectAnswerLabel(participantField.options, selected)
                      : "";

                    return (
                      <field.SelectField
                        id={id}
                        label={participantField.label}
                        required={participantField.required}
                        options={[
                          ...active.map((option) => ({ label: option.label, value: option.id })),
                          ...(keptRemoved
                            ? [
                                {
                                  label: `${removedLabel} (no longer offered)`,
                                  value: selected.optionId,
                                },
                              ]
                            : []),
                        ]}
                        selectedValue={selected?.optionId ?? ""}
                        onSelectedValueChange={(optionId) =>
                          field.handleChange({
                            optionId,
                            label:
                              active.find((option) => option.id === optionId)?.label ??
                              removedLabel,
                          })
                        }
                      />
                    );
                  }

                  case "checkbox":
                    return (
                      <field.CheckboxField
                        id={id}
                        label={participantField.label}
                        required={participantField.required}
                      />
                    );
                  case "phone":
                    return (
                      <field.PhoneField
                        id={id}
                        label={participantField.label}
                        required={participantField.required}
                      />
                    );
                }
              }}
            </form.AppField>
          );
        })}
      </>
    );
  },
});

const DiscountCodeFieldset = withForm({
  defaultValues: EMPTY_REGISTRATION,
  props: { disabled: false, locked: false },
  render: function DiscountCodeFieldsetRender({ form, disabled, locked }) {
    return (
      <Fieldset disabled={disabled} className="mt-4 min-w-0">
        <form.AppField
          name="discountCode"
          listeners={{ onChange: () => setDiscountCodeRefusal(form, undefined) }}
        >
          {(field) => (
            <field.TextField
              id={DISCOUNT_CODE_INPUT_ID}
              label="Discount code (optional)"
              autoCapitalize="characters"
              readOnly={locked}
            />
          )}
        </form.AppField>
      </Fieldset>
    );
  },
});

export function RegistrationForm({
  event,
  fields,
  onBack,
  onVerifyingChange,
}: {
  event: PublicEvent["event"];
  fields: RegistrationField[];
  onBack: MouseEventHandler<HTMLButtonElement>;
  onVerifyingChange: (verifying: boolean) => void;
}) {
  const register = useAction(api.registrations.register);
  const { altchaRef, requestCode } = useVerificationCodeRequest(event.slug);
  const [step, setStepState] = useState<RegistrationStep>({ kind: "details" });
  const [checkingCode, setCheckingCode] = useState(false);

  function setStep(next: RegistrationStep) {
    if (next.kind === "details") setDiscountCodeRefusal(form, undefined);
    setStepState(next);
    onVerifyingChange(next.kind !== "details");
  }

  const createCheckout = useAction(api.checkouts.actions.createCheckout);
  const navigate = useNavigate();
  const submissionKeyRef = useRef<string | null>(null);
  const [attemptAnswers, setAttemptAnswers] = useState<Record<string, AnswerValue>>({});

  useEffect(() => {
    const returning = currentCheckoutAttempt(event.slug);

    if (returning) submissionKeyRef.current = returning;
  }, [event.slug]);
  const isPaid = event.ticketPriceCents > 0;

  const registrationSchema = z
    .object({
      attendeeName: personNameSchema,
      attendeeEmail: personEmailSchema,
      answers: participantAnswersSchema,
      discountCode: z.string(),
    })
    .superRefine((value, ctx) => {
      validateParticipantAnswers(value.answers, fields, ctx, { keptAnswers: attemptAnswers });
    });

  const defaultAnswers = fields.reduce<Record<string, AnswerValue>>((answers, field) => {
    answers[field._id] = field.type === "checkbox" ? false : null;

    return answers;
  }, {});

  const form = useAppForm({
    defaultValues: {
      attendeeName: "",
      attendeeEmail: "",
      answers: defaultAnswers,
      discountCode: "",
    } satisfies RegistrationFormValues,
    validators: { onSubmit: registrationSchema },
    listeners: revalidateAfterFailedSubmit,
    onSubmit: async ({ value }) => {
      const parsed = registrationSchema.parse(value);

      try {
        setStep({ kind: "code", ...(await requestCode(parsed.attendeeEmail)) });
      } catch (err) {
        toastError(err, "Could not send a verification code");
      }
    },
  });

  function showOutcome(
    outcome: VerifiedOutcome,
    person: { name: string; email: string },
    verification: Verification,
  ): string | null {
    switch (outcome.kind) {
      case "code-rejected":
      case "allowlist-unavailable":
        return submissionRefusalMessage(outcome);
      case "not-allowlisted":
        setStep({ kind: "not-allowlisted", refusal: outcome });

        return null;
      case "already-registered":
        setStep({ kind: "already-registered", email: person.email, verification });

        return null;
      case "full":
        setStep({ kind: "full", name: person.name, email: person.email, verification });

        return null;
    }
  }

  async function registerWithCode(verificationCode: string): Promise<string | null> {
    if (focusRefusedDiscountCode(form)) return null;

    setCheckingCode(true);

    try {
      return await submitWithCode(verificationCode);
    } finally {
      setCheckingCode(false);
    }
  }

  async function submitWithCode(verificationCode: string): Promise<string | null> {
    if (step.kind !== "code") return null;

    const parsedResult = registrationSchema.safeParse(form.state.values);

    if (!parsedResult.success) {
      return parsedResult.error.issues[0]?.message ?? "Please check your registration details";
    }

    const parsed = parsedResult.data;
    const person = { name: parsed.attendeeName, email: parsed.attendeeEmail };
    const verification = { verificationCode, verificationRequest: step.verificationRequest };

    const payload = {
      eventSlug: event.slug,
      attendeeName: parsed.attendeeName,
      attendeeEmail: parsed.attendeeEmail,
      answers: parsed.answers,
      ...verification,
    };

    if (isPaid) {
      submissionKeyRef.current ??= crypto.randomUUID();
      saveCheckoutAttempt(event.slug, submissionKeyRef.current);
      setAttemptAnswers(payload.answers);

      const result = await createCheckout({
        ...payload,
        discountCode: parsed.discountCode.trim() || undefined,
        submissionKey: submissionKeyRef.current,
      });

      switch (result.kind) {
        case "registered":
          clearCheckoutAttempt(event.slug);
          submissionKeyRef.current = null;
          setAttemptAnswers({});
          toast.success("You're registered!");
          await navigate({ to: "/t/$token", params: { token: result.accessToken } });

          return null;
        case "redirect":
          window.location.href = result.url;

          return null;
        case "discount-code-rejected":
          refuseDiscountCode(form, result.message);

          return null;
        default:
          return showOutcome(result, person, verification);
      }
    }

    const result = await register(payload);

    if (result.kind !== "registered") return showOutcome(result, person, verification);

    toast.success("You're registered!");
    await navigate({ to: "/t/$token", params: { token: result.accessToken } });

    return null;
  }

  const headingId = useId();
  const formId = useId();

  return (
    <section aria-labelledby={headingId}>
      <Stack gap={6}>
        <Row className="justify-between">
          <Row gap={2}>
            <Button
              variant="ghost"
              size="icon-sm"
              className="-ms-2"
              aria-label="Back"
              onClick={onBack}
            >
              <ArrowLeftIcon />
            </Button>
            <Text variant="subheading" as="h2" id={headingId}>
              Register
            </Text>
          </Row>
          <Text variant="caption">{formatTicketPrice(event.ticketPriceCents)}</Text>
        </Row>

        <form
          id={formId}
          noValidate
          aria-labelledby={headingId}
          onSubmit={(e) => {
            e.preventDefault();

            if (step.kind === "details") void form.handleSubmit();
          }}
        >
          <Fieldset disabled={step.kind !== "details"} className="min-w-0">
            <Stack gap={4}>
              <form.AppField name="attendeeName">
                {(field) => <field.TextField label="Full name" autoComplete="name" required />}
              </form.AppField>
              <form.AppField name="attendeeEmail">
                {(field) => (
                  <field.TextField label="Email" type="email" autoComplete="email" required />
                )}
              </form.AppField>

              <ParticipantAnswerFields form={form} fields={fields} keptAnswers={attemptAnswers} />
            </Stack>
          </Fieldset>
          {isPaid ? (
            <DiscountCodeFieldset
              form={form}
              disabled={step.kind !== "details" && step.kind !== "code"}
              locked={checkingCode}
            />
          ) : null}
        </form>

        <AnimatedHeight>
          <Stack gap={3} hidden={step.kind !== "details"}>
            <AltchaWidget ref={altchaRef} form={formId} />
            <form.AppForm>
              <form.SubmitButton
                form={formId}
                size="lg"
                className="w-full"
                pendingLabel="Sending code…"
              >
                {isPaid ? "Continue to payment" : "Complete registration"}
              </form.SubmitButton>
            </form.AppForm>
            <Text variant="caption" className="text-center">
              We'll email you a code to confirm your address.
            </Text>
          </Stack>

          <RegistrationStepPanel
            step={step}
            eventSlug={event.slug}
            waitlistConfirmationText={event.waitlistConfirmationText}
            onVerify={registerWithCode}
            onResend={async () => {
              if (step.kind !== "code") return;

              await resendCode(form, async () => {
                const sent = await requestCode(step.email);

                setStepState((current) => (current === step ? { kind: "code", ...sent } : current));
              });
            }}
            onChangeEmail={() => setStep({ kind: "details" })}
            onJoinedWaitlist={(name) => setStep({ kind: "joined-waitlist", name })}
            onNotAllowlisted={(refusal) => setStep({ kind: "not-allowlisted", refusal })}
          />
        </AnimatedHeight>
      </Stack>
    </section>
  );
}

function RegistrationStepPanel({
  step,
  eventSlug,
  waitlistConfirmationText,
  onVerify,
  onResend,
  onChangeEmail,
  onJoinedWaitlist,
  onNotAllowlisted,
}: {
  step: RegistrationStep;
  eventSlug: string;
  waitlistConfirmationText: string | undefined;
  onVerify: (code: string) => Promise<string | null>;
  onResend: () => Promise<void>;
  onChangeEmail: () => void;
  onJoinedWaitlist: (name: string) => void;
  onNotAllowlisted: (refusal: NotAllowlisted) => void;
}) {
  switch (step.kind) {
    case "details":
      return null;
    case "code":
      return (
        <VerificationCodeStep
          email={step.email}
          onVerify={onVerify}
          onResend={onResend}
          onChangeEmail={onChangeEmail}
        />
      );
    case "already-registered":
      return (
        <AlreadyRegistered
          eventSlug={eventSlug}
          email={step.email}
          verification={step.verification}
        />
      );
    case "full":
      return (
        <FullAfterVerification
          eventSlug={eventSlug}
          name={step.name}
          email={step.email}
          verification={step.verification}
          onJoined={() => onJoinedWaitlist(step.name)}
          onNotAllowlisted={onNotAllowlisted}
        />
      );
    case "not-allowlisted":
      return <AllowlistRefusalNotice refusal={step.refusal} onChangeEmail={onChangeEmail} />;
    case "joined-waitlist":
      return (
        <WaitlistJoined
          name={step.name}
          emailTrigger="spot-opens"
          confirmationText={waitlistConfirmationText}
        />
      );
  }
}
