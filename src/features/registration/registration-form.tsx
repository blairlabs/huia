import { useEffect, useId, useRef, type MouseEventHandler } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useAction, useMutation } from "convex/react";
import type { FunctionArgs } from "convex/server";
import { ArrowLeftIcon } from "lucide-react";
import { toast, toastError } from "@/lib/toast";
import { z } from "zod";
import { useAppForm } from "@/components/forms/form";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import { formatTicketPrice } from "@/shared/money";
import { personEmailSchema, personNameSchema } from "@/shared/person";
import { participantAnswersSchema, validateParticipantAnswers } from "@/shared/participant-answers";
import {
  clearCheckoutAttempt,
  currentCheckoutAttempt,
  saveCheckoutAttempt,
} from "@/features/registration/checkout-attempt";
import type { PublicEvent } from "@/features/public-event/use-public-event";

type RegisterArgs = FunctionArgs<typeof api.registrations.register>;

type RegistrationFormValues = Pick<RegisterArgs, "attendeeName" | "attendeeEmail" | "answers"> & {
  discountCode: string;
};

type AnswerValue = RegisterArgs["answers"][string];

type RegistrationField = PublicEvent["fields"][number];

export function RegistrationForm({
  event,
  fields,
  onBack,
}: {
  event: PublicEvent["event"];
  fields: RegistrationField[];
  onBack: MouseEventHandler<HTMLButtonElement>;
}) {
  const register = useMutation(api.registrations.register);
  const createCheckout = useAction(api.checkouts.actions.createCheckout);
  const navigate = useNavigate();
  const submissionKeyRef = useRef<string | null>(null);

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
      validateParticipantAnswers(value.answers, fields, ctx);
    });

  const defaultAnswers = fields.reduce<Record<string, AnswerValue>>((answers, field) => {
    answers[field._id] = field.type === "checkbox" ? false : "";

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
    onSubmit: async ({ value }) => {
      const parsed = registrationSchema.parse(value);

      const payload = {
        eventSlug: event.slug,
        attendeeName: parsed.attendeeName,
        attendeeEmail: parsed.attendeeEmail,
        answers: parsed.answers,
      };

      try {
        if (isPaid) {
          submissionKeyRef.current ??= crypto.randomUUID();
          saveCheckoutAttempt(event.slug, submissionKeyRef.current);

          const result = await createCheckout({
            ...payload,
            discountCode: parsed.discountCode.trim() || undefined,
            submissionKey: submissionKeyRef.current,
          });

          if ("accessToken" in result) {
            clearCheckoutAttempt(event.slug);
            submissionKeyRef.current = null;
            toast.success("You're registered!");
            await navigate({ to: "/t/$token", params: { token: result.accessToken } });

            return;
          }

          window.location.href = result.url;

          return;
        }

        const { accessToken } = await register(payload);
        toast.success("You're registered!");
        await navigate({ to: "/t/$token", params: { token: accessToken } });
      } catch (err) {
        toastError(err, "Registration failed");
      }
    },
  });

  const headingId = useId();

  return (
    <form
      aria-labelledby={headingId}
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit();
      }}
    >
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

        <Stack gap={4}>
          <form.AppField name="attendeeName">
            {(field) => <field.TextField label="Full name" autoComplete="name" required />}
          </form.AppField>
          <form.AppField name="attendeeEmail">
            {(field) => (
              <field.TextField label="Email" type="email" autoComplete="email" required />
            )}
          </form.AppField>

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
                    case "select":
                      return (
                        <field.SelectField
                          id={id}
                          label={participantField.label}
                          required={participantField.required}
                          options={(participantField.options ?? []).map((option) => ({
                            label: option,
                            value: option,
                          }))}
                        />
                      );
                    case "checkbox":
                      return (
                        <field.CheckboxField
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

          {isPaid ? (
            <form.AppField name="discountCode">
              {(field) => (
                <field.TextField label="Discount code (optional)" autoCapitalize="characters" />
              )}
            </form.AppField>
          ) : null}
        </Stack>

        <Stack gap={3}>
          <form.AppForm>
            <form.SubmitButton
              size="lg"
              className="w-full"
              pendingLabel={isPaid ? "Continuing…" : "Registering…"}
            >
              {isPaid ? "Continue to payment" : "Complete registration"}
            </form.SubmitButton>
          </form.AppForm>
          <Text variant="caption" className="text-center">
            {isPaid ? "You'll complete payment on Stripe." : "A ticket will be emailed to you."}
          </Text>
        </Stack>
      </Stack>
    </form>
  );
}
