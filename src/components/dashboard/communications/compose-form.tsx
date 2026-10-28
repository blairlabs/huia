import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { z } from "zod";
import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { useAppForm } from "@/components/forms/form";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FieldDescription, FieldLabel } from "@/components/ui/field";
import { MAX_CAMPAIGN_SCHEDULE_AHEAD_MS } from "@/convex/lib/limits";
import { toastError } from "@/lib/toast";
import { toast } from "sonner";

type Variable = { key: string; label: string };
type ComposeField = "subject" | "body";

function formatLocalDateTimeInputValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

const composeSchema = z
  .object({
    subject: z.string().trim().min(1, "A subject is required"),
    body: z.string().trim().min(1, "A message is required"),
    schedule: z.boolean(),
    scheduledAt: z.string(),
  })
  .superRefine((value, ctx) => {
    if (!value.schedule) return;
    const ts = Date.parse(value.scheduledAt);
    if (!value.scheduledAt || Number.isNaN(ts)) {
      ctx.addIssue({ code: "custom", path: ["scheduledAt"], message: "Choose a date and time" });
    } else if (ts <= Date.now()) {
      ctx.addIssue({ code: "custom", path: ["scheduledAt"], message: "Pick a time in the future" });
    } else if (ts > Date.now() + MAX_CAMPAIGN_SCHEDULE_AHEAD_MS) {
      ctx.addIssue({
        code: "custom",
        path: ["scheduledAt"],
        message: "Pick a time within the next year",
      });
    }
  });

export function ComposeForm({
  eventId,
  orgSlug,
  variables,
  recipientCount,
}: {
  eventId: Id<"events">;
  orgSlug: string;
  variables: Variable[];
  recipientCount: number;
}) {
  const createAndSend = useMutation(api.communications.createAndSend);
  const navigate = useNavigate();
  const [activeField, setActiveField] = useState<ComposeField>("body");
  const [earliestScheduleAt, setEarliestScheduleAt] = useState<string | undefined>(undefined);

  useEffect(() => {
    setEarliestScheduleAt(formatLocalDateTimeInputValue(new Date(Date.now() + 60_000)));
  }, []);

  const form = useAppForm({
    defaultValues: { subject: "", body: "", schedule: false, scheduledAt: "" },
    validators: { onSubmit: composeSchema },
    onSubmit: async ({ value }) => {
      try {
        const parsed = composeSchema.parse(value);
        const scheduledFor = parsed.schedule ? Date.parse(parsed.scheduledAt) : undefined;
        await createAndSend({
          eventId,
          subject: parsed.subject,
          body: parsed.body,
          scheduledFor,
        });
        toast.success(scheduledFor ? "Email scheduled" : "Email is sending");
        await navigate({
          to: "/dashboard/$org/events/$event/communications",
          params: { org: orgSlug, event: eventId },
        });
      } catch (err) {
        toastError(err, "Could not send email");
      }
    },
  });

  function insertVariable(key: string) {
    const token = `{{ ${key} }}`;
    const current = form.state.values[activeField] ?? "";
    const control = document.getElementById(activeField) as
      | HTMLInputElement
      | HTMLTextAreaElement
      | null;
    const start = control?.selectionStart ?? current.length;
    const end = control?.selectionEnd ?? start;
    const before = current.slice(0, start);
    const after = current.slice(end);
    const leadingSpace = before.length > 0 && !/\s$/.test(before) ? " " : "";
    const trailingSpace = after.length > 0 && !/^\s/.test(after) ? " " : "";
    const nextCaret = before.length + leadingSpace.length + token.length;

    form.setFieldValue(activeField, `${before}${leadingSpace}${token}${trailingSpace}${after}`);
    requestAnimationFrame(() => {
      control?.focus();
      control?.setSelectionRange(nextCaret, nextCaret);
    });
  }

  return (
    <Card>
      <CardContent>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void form.handleSubmit();
          }}
        >
          <Stack gap={4}>
            <Text variant="muted">
              This email will be sent to{" "}
              <span className="tabular-nums font-medium">{recipientCount}</span> subscribed
              participant(s).
            </Text>

            <form.AppField name="subject">
              {(field) => (
                <div onFocusCapture={() => setActiveField("subject")}>
                  <field.TextField label="Subject" required />
                </div>
              )}
            </form.AppField>

            <form.AppField name="body">
              {(field) => (
                <div onFocusCapture={() => setActiveField("body")}>
                  <field.TextareaField
                    label="Message"
                    required
                    rows={10}
                    placeholder={"Hi {{ name }},\n\n…"}
                  />
                </div>
              )}
            </form.AppField>

            <Stack gap={2}>
              <FieldLabel>Insert a variable</FieldLabel>
              <FieldDescription>
                Adds to the {activeField === "subject" ? "subject" : "message"}. Each is replaced
                with the participant&apos;s details when sent.
              </FieldDescription>
              <Row gap={2} className="flex-wrap">
                {variables.map((variable) => (
                  <Button
                    key={variable.key}
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => insertVariable(variable.key)}
                  >
                    {variable.label}
                  </Button>
                ))}
              </Row>
            </Stack>

            <form.AppField name="schedule">
              {(field) => <field.SwitchField label="Schedule for later" inline />}
            </form.AppField>

            <form.Subscribe selector={(state) => state.values.schedule}>
              {(schedule) =>
                schedule ? (
                  <form.AppField name="scheduledAt">
                    {(field) => (
                      <field.TextField
                        label="Send at"
                        type="datetime-local"
                        min={earliestScheduleAt}
                      />
                    )}
                  </form.AppField>
                ) : null
              }
            </form.Subscribe>

            <form.AppForm>
              <form.Subscribe selector={(state) => state.values.schedule}>
                {(schedule) => (
                  <form.SubmitButton pendingLabel={schedule ? "Scheduling…" : "Sending…"}>
                    {schedule ? "Schedule email" : "Send now"}
                  </form.SubmitButton>
                )}
              </form.Subscribe>
            </form.AppForm>
          </Stack>
        </form>
      </CardContent>
    </Card>
  );
}
