import { useState } from "react";
import { useMutation } from "convex/react";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { useAppForm } from "@/components/forms/form";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toastError } from "@/lib/toast";

const waitlistSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  email: z
    .string()
    .trim()
    .pipe(z.email("A valid email is required"))
    .transform((email) => email.toLowerCase()),
});

const DEFAULT_CONFIRMATION = "You're on the waitlist. We'll email you when registration opens.";

export function WaitlistForm({
  org,
  event,
  confirmationText,
}: {
  org: string;
  event: string;
  confirmationText?: string;
}) {
  const join = useMutation(api.waitlist.join);
  const [joinedName, setJoinedName] = useState<string | null>(null);
  const form = useAppForm({
    defaultValues: { name: "", email: "" },
    validators: { onSubmit: waitlistSchema },
    onSubmit: async ({ value }) => {
      try {
        const parsed = waitlistSchema.parse(value);
        await join({ orgSlug: org, eventSlug: event, name: parsed.name, email: parsed.email });
        setJoinedName(parsed.name);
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
      </CardHeader>
      <CardContent>
        {joinedName ? (
          <Stack gap={2}>
            <Text className="font-medium">Thanks, {joinedName}.</Text>
            <Text variant="muted">{confirmationText?.trim() || DEFAULT_CONFIRMATION}</Text>
          </Stack>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void form.handleSubmit();
            }}
          >
            <Stack gap={4}>
              <Text variant="muted">
                Leave your details and we'll email you when registration opens.
              </Text>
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
      </CardContent>
    </Card>
  );
}
