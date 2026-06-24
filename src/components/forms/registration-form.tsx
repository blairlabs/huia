import { useForm } from "@tanstack/react-form";
import { useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { toast } from "sonner";
import { z } from "zod";
import { Brand } from "@/components/brand";
import {
  CheckboxFormField,
  NativeSelectFormField,
  TextareaFormField,
  TextFormField,
} from "@/components/forms/tanstack-fields";
import { Muted, PageTitle, Stack } from "@/components/primitives";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";

type RegisterArgs = FunctionArgs<typeof api.registrations.register>;
type RegistrationFormValues = Pick<RegisterArgs, "attendeeName" | "attendeeEmail" | "answers">;
type AnswerValue = RegisterArgs["answers"][string];
type PublicEvent = NonNullable<FunctionReturnType<typeof api.events.getPublic>>;
type RegistrationField = PublicEvent["fields"][number];

const answerValueSchema = z.union([z.string(), z.boolean(), z.null()]);

export function RegistrationForm({
  org,
  event,
  eventName,
  fields,
}: {
  org: string;
  event: string;
  eventName: string;
  fields: RegistrationField[];
}) {
  const register = useMutation(api.registrations.register);
  const navigate = useNavigate();

  const registrationSchema = z
    .object({
      attendeeName: z.string().trim().min(1, "Full name is required"),
      attendeeEmail: z
        .string()
        .trim()
        .email("A valid email is required")
        .transform((email) => email.toLowerCase()),
      answers: z.record(z.string(), answerValueSchema),
    })
    .superRefine((value, ctx) => {
      for (const field of fields) {
        const answer = value.answers[field._id];
        const empty =
          answer === undefined ||
          answer === null ||
          (typeof answer === "string" && answer.trim() === "") ||
          (field.type === "checkbox" && answer === false);

        if (field.required && empty) {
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

  const form = useForm({
    defaultValues: {
      attendeeName: "",
      attendeeEmail: "",
      answers: defaultAnswers,
    } satisfies RegistrationFormValues,
    validators: { onSubmit: registrationSchema },
    onSubmit: async ({ value }) => {
      const parsed = registrationSchema.parse(value);
      try {
        const { accessToken } = await register({
          orgSlug: org,
          eventSlug: event,
          attendeeName: parsed.attendeeName,
          attendeeEmail: parsed.attendeeEmail,
          answers: parsed.answers,
        });
        toast.success("You're registered!");
        await navigate({ to: "/t/$token", params: { token: accessToken } });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Registration failed");
      }
    },
  });

  return (
    <div className="mx-auto max-w-xl px-6 py-10">
      <Brand to="/home" className="mb-8" />
      <Stack gap={6}>
        <Stack gap={1}>
          <PageTitle>Register for {eventName}</PageTitle>
          <Muted>Free registration · a ticket will be emailed to you.</Muted>
        </Stack>

        <Card>
          <CardContent className="py-6">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void form.handleSubmit();
              }}
            >
              <Stack gap={4}>
                <form.Field name="attendeeName">
                  {(field) => <TextFormField field={field} label="Full name" required />}
                </form.Field>
                <form.Field name="attendeeEmail">
                  {(field) => <TextFormField field={field} label="Email" type="email" required />}
                </form.Field>

                {fields.map((customField) => {
                  const fieldName = `answers.${customField._id}` as `answers.${string}`;
                  const id = `field-${customField._id}`;

                  return (
                    <form.Field key={customField._id} name={fieldName}>
                      {(field) =>
                        customField.type === "text" ? (
                          <TextFormField
                            field={field}
                            id={id}
                            label={customField.label}
                            required={customField.required}
                          />
                        ) : customField.type === "textarea" ? (
                          <TextareaFormField
                            field={field}
                            id={id}
                            label={customField.label}
                            required={customField.required}
                          />
                        ) : customField.type === "select" ? (
                          <NativeSelectFormField
                            field={field}
                            id={id}
                            label={customField.label}
                            required={customField.required}
                            options={(customField.options ?? []).map((option) => ({
                              label: option,
                              value: option,
                            }))}
                          />
                        ) : (
                          <CheckboxFormField
                            field={field}
                            id={id}
                            label={customField.label}
                            required={customField.required}
                          />
                        )
                      }
                    </form.Field>
                  );
                })}

                <form.Subscribe
                  selector={(state) => ({
                    canSubmit: state.canSubmit,
                    isSubmitting: state.isSubmitting,
                  })}
                >
                  {({ canSubmit, isSubmitting }) => (
                    <Button type="submit" disabled={isSubmitting || !canSubmit}>
                      {isSubmitting ? "Registering…" : "Complete registration"}
                    </Button>
                  )}
                </form.Subscribe>
              </Stack>
            </form>
          </CardContent>
        </Card>
      </Stack>
    </div>
  );
}
