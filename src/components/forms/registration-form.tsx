import { useEffect, useRef } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useAction, useMutation } from "convex/react";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { toast } from "sonner";
import { z } from "zod";
import { PublicRegisterBreadcrumb } from "@/components/public/public-breadcrumbs";
import { useAppForm } from "@/components/forms/form";
import { Container, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Card, CardContent } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { CHECKOUT_ATTEMPT_SEARCH_PARAM } from "@/convex/lib/checkoutAttempt";
import { validateParticipantAnswers } from "@/convex/lib/participantAnswers";
import { formatPrice } from "@/lib/format";
import { toastError } from "@/lib/toast";

type RegisterArgs = FunctionArgs<typeof api.registrations.register>;
type RegistrationFormValues = Pick<RegisterArgs, "attendeeName" | "attendeeEmail" | "answers"> & {
  discountCode: string;
};
type AnswerValue = RegisterArgs["answers"][string];
type PublicEvent = NonNullable<FunctionReturnType<typeof api.events.getPublic>>;
type RegistrationField = PublicEvent["fields"][number];

const answerValueSchema = z.union([z.string(), z.boolean(), z.null()]);

export function RegistrationForm({
  org,
  event,
  eventName,
  fields,
  ticketPriceCents,
  organisation,
  resumeAttempt,
}: {
  org: string;
  event: string;
  eventName: string;
  fields: RegistrationField[];
  ticketPriceCents: number;
  organisation: PublicEvent["org"];
  resumeAttempt?: string;
}) {
  const register = useMutation(api.registrations.register);
  const createCheckout = useAction(api.checkoutsActions.createCheckout);
  const navigate = useNavigate();
  // Identifies this form attempt so a retry, double-submit, or return from
  // Stripe (cancel or browser back) resumes the same pending checkout. Any other
  // page load is a new attempt, so registering again with the same email (e.g.
  // a second child) gets its own checkout.
  const submissionKeyRef = useRef<string | null>(resumeAttempt ?? null);

  // The key has been captured; drop it from the URL so a later visit to this
  // address doesn't resume an attempt that is long finished.
  useEffect(() => {
    if (!resumeAttempt) return;
    void navigate({
      to: "/$org/$event/register",
      params: { org, event },
      search: {},
      replace: true,
    });
  }, [resumeAttempt, navigate, org, event]);
  const isPaid = ticketPriceCents > 0;

  const registrationSchema = z
    .object({
      attendeeName: z.string().trim().min(1, "Full name is required"),
      attendeeEmail: z
        .string()
        .trim()
        .email("A valid email is required")
        .transform((email) => email.toLowerCase()),
      answers: z.record(z.string(), answerValueSchema),
      discountCode: z.string(),
    })
    .superRefine((value, ctx) => {
      validateParticipantAnswers(value.answers, fields, ctx, { validateSelectOptions: true });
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
        orgSlug: org,
        eventSlug: event,
        attendeeName: parsed.attendeeName,
        attendeeEmail: parsed.attendeeEmail,
        answers: parsed.answers,
      };

      try {
        if (isPaid) {
          submissionKeyRef.current ??= crypto.randomUUID();
          const result = await createCheckout({
            ...payload,
            discountCode: parsed.discountCode.trim() || undefined,
            submissionKey: submissionKeyRef.current,
          });
          if ("accessToken" in result) {
            toast.success("You're registered!");
            await navigate({ to: "/t/$token", params: { token: result.accessToken } });
            return;
          }
          // Record the attempt in this history entry so browser back from Stripe
          // (without the back-forward cache) also resumes it.
          const resumeUrl = new URL(window.location.href);
          resumeUrl.searchParams.set(CHECKOUT_ATTEMPT_SEARCH_PARAM, submissionKeyRef.current);
          window.history.replaceState(window.history.state, "", resumeUrl);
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

  return (
    <Container size="5xl">
      <div className="mb-8">
        <PublicRegisterBreadcrumb org={organisation} eventSlug={event} eventName={eventName} />
      </div>
      <Stack gap={6}>
        <Stack gap={1}>
          <Text variant="title">Register for {eventName}</Text>
          <Text variant="muted">
            {isPaid
              ? `${formatPrice(ticketPriceCents)} · you'll complete payment on Stripe`
              : "Free registration · a ticket will be emailed to you."}
          </Text>
        </Stack>

        <Card>
          <CardContent>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void form.handleSubmit();
              }}
            >
              <Stack gap={4}>
                <form.AppField name="attendeeName">
                  {(field) => <field.TextField label="Full name" required />}
                </form.AppField>
                <form.AppField name="attendeeEmail">
                  {(field) => <field.TextField label="Email" type="email" required />}
                </form.AppField>

                {fields.map((participantField) => {
                  const fieldName = `answers.${participantField._id}` as `answers.${string}`;
                  const id = `field-${participantField._id}`;

                  return (
                    <form.AppField key={participantField._id} name={fieldName}>
                      {(field) =>
                        participantField.type === "text" ? (
                          <field.TextField
                            id={id}
                            label={participantField.label}
                            required={participantField.required}
                          />
                        ) : participantField.type === "textarea" ? (
                          <field.TextareaField
                            id={id}
                            label={participantField.label}
                            required={participantField.required}
                          />
                        ) : participantField.type === "select" ? (
                          <field.NativeSelectField
                            id={id}
                            label={participantField.label}
                            required={participantField.required}
                            options={(participantField.options ?? []).map((option) => ({
                              label: option,
                              value: option,
                            }))}
                          />
                        ) : (
                          <field.CheckboxField
                            id={id}
                            label={participantField.label}
                            required={participantField.required}
                          />
                        )
                      }
                    </form.AppField>
                  );
                })}

                {isPaid ? (
                  <form.AppField name="discountCode">
                    {(field) => (
                      <field.TextField
                        label="Discount code (optional)"
                        autoCapitalize="characters"
                      />
                    )}
                  </form.AppField>
                ) : null}

                <form.AppForm>
                  <form.SubmitButton pendingLabel={isPaid ? "Continuing…" : "Registering…"}>
                    {isPaid ? "Continue to payment" : "Complete registration"}
                  </form.SubmitButton>
                </form.AppForm>
              </Stack>
            </form>
          </CardContent>
        </Card>
      </Stack>
    </Container>
  );
}
