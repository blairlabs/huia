import { useNavigate } from "@tanstack/react-router";
import { useAction, useMutation } from "convex/react";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { toast } from "sonner";
import { z } from "zod";
import { OrgBrand } from "@/components/org-brand";
import { useAppForm } from "@/components/forms/form";
import { Container, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Card, CardContent } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { isAnswerEmpty } from "@/convex/lib/participantAnswers";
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
}: {
  org: string;
  event: string;
  eventName: string;
  fields: RegistrationField[];
  ticketPriceCents: number;
  organisation: PublicEvent["org"];
}) {
  const register = useMutation(api.registrations.register);
  const createCheckout = useAction(api.checkoutsActions.createCheckout);
  const navigate = useNavigate();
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
      for (const field of fields) {
        const answer = value.answers[field._id];
        if (field.required && isAnswerEmpty(answer, field.type)) {
          ctx.addIssue({
            code: "custom",
            message: `${field.label} is required`,
            path: ["answers", field._id],
          });
          continue;
        }

        if (
          field.type === "select" &&
          typeof answer === "string" &&
          answer.trim() !== "" &&
          !(field.options ?? []).includes(answer)
        ) {
          ctx.addIssue({
            code: "custom",
            message: `Select a valid ${field.label}`,
            path: ["answers", field._id],
          });
        }
      }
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
          const result = await createCheckout({
            ...payload,
            discountCode: parsed.discountCode.trim() || undefined,
          });
          if ("accessToken" in result) {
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

  return (
    <Container size="xl">
      <OrgBrand org={organisation} className="mb-8" />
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

                {fields.map((customField) => {
                  const fieldName = `answers.${customField._id}` as `answers.${string}`;
                  const id = `field-${customField._id}`;

                  return (
                    <form.AppField key={customField._id} name={fieldName}>
                      {(field) =>
                        customField.type === "text" ? (
                          <field.TextField
                            id={id}
                            label={customField.label}
                            required={customField.required}
                          />
                        ) : customField.type === "textarea" ? (
                          <field.TextareaField
                            id={id}
                            label={customField.label}
                            required={customField.required}
                          />
                        ) : customField.type === "select" ? (
                          <field.NativeSelectField
                            id={id}
                            label={customField.label}
                            required={customField.required}
                            options={(customField.options ?? []).map((option) => ({
                              label: option,
                              value: option,
                            }))}
                          />
                        ) : (
                          <field.CheckboxField
                            id={id}
                            label={customField.label}
                            required={customField.required}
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
