import { useRef, useState } from "react";
import { BracesIcon } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { z } from "zod";
import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { useAppForm } from "@/components/forms/form";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import { nounForCount } from "@/lib/describe-list-count";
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
  const subjectRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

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

  function insertVariable(field: ComposeField, key: string) {
    const token = `{{ ${key} }}`;
    const current = form.state.values[field];
    const control = field === "subject" ? subjectRef.current : bodyRef.current;

    const start = control?.selectionStart ?? current.length;
    const end = control?.selectionEnd ?? start;
    const before = current.slice(0, start);
    const after = current.slice(end);
    const leadingSpace = before.length > 0 && !/\s$/.test(before) ? " " : "";
    const trailingSpace = after.length > 0 && !/^\s/.test(after) ? " " : "";
    const nextCaret = before.length + leadingSpace.length + token.length;

    form.setFieldValue(field, `${before}${leadingSpace}${token}${trailingSpace}${after}`);
    requestAnimationFrame(() => {
      control?.focus();
      control?.setSelectionRange(nextCaret, nextCaret);
    });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit();
      }}
    >
      <Stack gap={4}>
        <form.AppField name="subject">
          {(field) => (
            <field.TextField
              ref={subjectRef}
              label="Subject"
              required
              endAddon={
                <ComposeVariableMenu
                  label="Insert variable in subject"
                  variables={variables}
                  onInsert={(key) => insertVariable("subject", key)}
                />
              }
            />
          )}
        </form.AppField>

        <form.AppField name="body">
          {(field) => (
            <field.TextareaField
              ref={bodyRef}
              label="Message"
              required
              style={{ minHeight: "11rem", resize: "vertical" }}
              placeholder={"Hi {{ name }},\n\n…"}
              endAddon={
                <ComposeVariableMenu
                  label="Insert variable in message"
                  variables={variables}
                  onInsert={(key) => insertVariable("body", key)}
                />
              }
            />
          )}
        </form.AppField>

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

        <Row gap={3} className="flex-wrap items-center justify-between">
          <Text variant="muted">
            This email will be sent to {recipientCount} subscribed{" "}
            {nounForCount(recipientCount, { singular: "participant", plural: "participants" })}.
          </Text>
          <form.AppForm>
            <form.Subscribe selector={(state) => state.values.schedule}>
              {(schedule) => (
                <form.SubmitButton pendingLabel={schedule ? "Scheduling…" : "Sending…"}>
                  {schedule ? "Schedule email" : "Send now"}
                </form.SubmitButton>
              )}
            </form.Subscribe>
          </form.AppForm>
        </Row>
      </Stack>
    </form>
  );
}

function ComposeVariableMenu({
  label,
  variables,
  onInsert,
}: {
  label: string;
  variables: TemplateVariable[];
  onInsert: (key: string) => void;
}) {
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            className="text-muted-foreground"
          />
        }
      >
        <BracesIcon />
      </MenuTrigger>
      <MenuPopup align="end" className="max-w-(--available-width)">
        {variables.map((variable) => (
          <MenuItem key={variable.key} onClick={() => onInsert(variable.key)}>
            <span className="min-w-0 wrap-anywhere">{variable.label}</span>
            <Text variant="caption" as="span" className="ms-auto min-w-0 wrap-anywhere font-mono">
              {`{{ ${variable.key} }}`}
            </Text>
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}
