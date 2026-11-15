import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { z } from "zod";
import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { useAppForm } from "@/components/forms/form";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { Card, CardPanel } from "@/components/ui/card";
import { FormFieldset } from "@/components/forms/form-fieldset";
import {
  campaignBodySchema,
  campaignScheduledForSchema,
  campaignSubjectSchema,
} from "@/shared/campaigns";
import { formatDateTimeInputValue } from "@/lib/format";
import { toast, toastError } from "@/lib/toast";
import type { TemplateVariable } from "@/shared/template-variables";

type ComposeField = "subject" | "body";

const composeSchema = z
  .object({
    subject: campaignSubjectSchema,
    body: campaignBodySchema,
    schedule: z.boolean(),
    scheduledAt: z.string(),
  })
  .superRefine((value, ctx) => {
    if (!value.schedule) return;

    const scheduledFor = Date.parse(value.scheduledAt);

    if (Number.isNaN(scheduledFor)) {
      ctx.addIssue({ code: "custom", path: ["scheduledAt"], message: "Choose a date and time" });

      return;
    }

    for (const issue of campaignScheduledForSchema.safeParse(scheduledFor).error?.issues ?? []) {
      ctx.addIssue({ code: "custom", path: ["scheduledAt"], message: issue.message });
    }
  })
  .transform(({ schedule, scheduledAt, ...content }) => ({
    ...content,
    scheduledFor: schedule ? Date.parse(scheduledAt) : undefined,
  }));

export function ComposeForm({
  eventId,
  variables,
  recipientCount,
}: {
  eventId: Id<"events">;
  variables: TemplateVariable[];
  recipientCount: number;
}) {
  const createAndSend = useMutation(api.communications.campaigns.createAndSend);
  const navigate = useNavigate();
  const [activeField, setActiveField] = useState<ComposeField>("body");

  const [earliestScheduleAt] = useState(() =>
    formatDateTimeInputValue(new Date(Date.now() + 60_000)),
  );

  const form = useAppForm({
    defaultValues: { subject: "", body: "", schedule: false, scheduledAt: "" },
    validators: { onSubmit: composeSchema },
    onSubmit: async ({ value }) => {
      try {
        const { scheduledFor, ...content } = composeSchema.parse(value);
        await createAndSend({ ...content, eventId, scheduledFor });
        toast.success(scheduledFor ? "Email scheduled" : "Email is sending");
        await navigate({
          to: "/dashboard/events/$event/communications",
          params: { event: eventId },
        });
      } catch (err) {
        toastError(err, "Could not send email");
      }
    },
  });

  function insertVariable(key: string) {
    const token = `{{ ${key} }}`;
    const current = form.state.values[activeField] ?? "";
    const element = document.querySelector(`#${activeField}`);

    const control =
      element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
        ? element
        : null;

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
      <CardPanel>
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

            <FormFieldset legend="Insert a variable" className="gap-2">
              <Text variant="caption">
                Adds to the {activeField === "subject" ? "subject" : "message"}. Each is replaced
                with the participant&apos;s details when sent.
              </Text>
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
            </FormFieldset>

            <form.AppField name="schedule">
              {(field) => <field.SwitchField label="Schedule for later" inline />}
            </form.AppField>

            <form.Subscribe selector={(state) => state.values.schedule}>
              {(schedule) =>
                schedule ? (
                  <form.AppField name="scheduledAt">
                    {(field) => <field.DateTimeField label="Send at" min={earliestScheduleAt} />}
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
      </CardPanel>
    </Card>
  );
}
