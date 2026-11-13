import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useAppForm } from "@/components/forms/form";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from "@/components/ui/card";
import { toastError } from "@/lib/toast";
import { DEFAULT_WAITLIST_CONFIRMATION_TEXT } from "@/shared/events";
import { personSchema } from "@/shared/person";

type WaitlistFormState = { status: "form" } | { status: "joined"; name: string };

export function WaitlistForm({
  event,
  confirmationText,
}: {
  event: string;
  confirmationText?: string;
}) {
  const join = useMutation(api.waitlist.join);
  const [formState, setFormState] = useState<WaitlistFormState>({ status: "form" });

  const form = useAppForm({
    defaultValues: { name: "", email: "" },
    validators: { onSubmit: personSchema },
    onSubmit: async ({ value }) => {
      try {
        const parsed = personSchema.parse(value);

        await join({ eventSlug: event, name: parsed.name, email: parsed.email });
        setFormState({ status: "joined", name: parsed.name });
        form.reset();
      } catch (err) {
        toastError(err, "Could not join waitlist");
      }
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Join the waitlist</CardTitle>
        {formState.status === "form" ? (
          <CardDescription>
            Leave your details and we'll email you when registration opens.
          </CardDescription>
        ) : null}
      </CardHeader>
      <CardPanel>
        {formState.status === "joined" ? (
          <Stack
            gap={2}
            className="transition-[opacity,translate] duration-250 ease-out starting:translate-y-1 starting:opacity-0 motion-reduce:starting:translate-y-0"
          >
            <Text className="font-medium">Thanks, {formState.name}.</Text>
            <Text variant="muted">
              {confirmationText?.trim() || DEFAULT_WAITLIST_CONFIRMATION_TEXT}
            </Text>
          </Stack>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void form.handleSubmit();
            }}
          >
            <Stack gap={4}>
              <form.AppField name="name">
                {(field) => <field.TextField label="Name" required />}
              </form.AppField>
              <form.AppField name="email">
                {(field) => <field.TextField label="Email" type="email" required />}
              </form.AppField>
              <form.AppForm>
                <form.SubmitButton pendingLabel="Joining…">Join waitlist</form.SubmitButton>
              </form.AppForm>
            </Stack>
          </form>
        )}
      </CardPanel>
    </Card>
  );
}
