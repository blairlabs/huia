import { useId, useRef, useState } from "react";
import { BracesIcon } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { useAction, useMutation } from "convex/react";
import { z } from "zod";
import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { FieldErrors } from "@/components/forms/field-errors";
import { useAppForm } from "@/components/forms/form";
import { Row, Stack } from "@/components/layout";
import {
  EMPTY_RICH_TEXT_CONTENT,
  richTextFieldSchema,
  type RichTextContent,
} from "@/components/rich-text/rich-text-content";
import { RichTextEditor, type RichTextEditorHandle } from "@/components/rich-text/rich-text-editor";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import { ToolbarButton } from "@/components/ui/toolbar";
import { nounForCount } from "@/lib/describe-list-count";
import {
  campaignBodyError,
  campaignScheduledForSchema,
  campaignSubjectSchema,
} from "@/shared/campaigns";
import { emailSuppressionMessage } from "@/shared/email-suppression";
import { formatDateTimeInputValue } from "@/lib/format";
import { toast, toastError } from "@/lib/toast";
import type { TemplateVariable } from "@/shared/template-variables";

const composeSchema = z
  .object({
    subject: campaignSubjectSchema,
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
  .transform(({ schedule, scheduledAt, subject }) => ({
    subject,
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
  const sendTestEmail = useAction(api.communications.campaignSend.sendTest);
  const navigate = useNavigate();
  const subjectRef = useRef<HTMLInputElement>(null);
  const bodyEditorRef = useRef<RichTextEditorHandle>(null);
  const bodyLabelId = useId();
  const bodyErrorId = useId();
  const [body, setBody] = useState<RichTextContent>(EMPTY_RICH_TEXT_CONTENT);
  const [bodyTouched, setBodyTouched] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);

  const bodyError = bodyTouched ? campaignBodyError(body) : undefined;

  const [earliestScheduleAt] = useState(() =>
    formatDateTimeInputValue(new Date(Date.now() + 60_000)),
  );

  const form = useAppForm({
    defaultValues: {
      subject: "",
      schedule: false,
      scheduledAt: "",
    },
    validators: { onSubmit: composeSchema },
    onSubmit: async ({ value }) => {
      setBodyTouched(true);

      if (campaignBodyError(body)) return;

      try {
        const { scheduledFor, subject } = composeSchema.parse(value);
        await createAndSend({ subject, body, eventId, scheduledFor });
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

  function insertSubjectVariable(key: string) {
    const token = `{{ ${key} }}`;
    const current = form.state.values.subject;
    const control = subjectRef.current;

    const start = control?.selectionStart ?? current.length;
    const end = control?.selectionEnd ?? start;
    const before = current.slice(0, start);
    const after = current.slice(end);
    const leadingSpace = before.length > 0 && !/\s$/.test(before) ? " " : "";
    const trailingSpace = after.length > 0 && !/^\s/.test(after) ? " " : "";
    const nextCaret = before.length + leadingSpace.length + token.length;

    form.setFieldValue("subject", `${before}${leadingSpace}${token}${trailingSpace}${after}`);
    requestAnimationFrame(() => {
      control?.focus();
      control?.setSelectionRange(nextCaret, nextCaret);
    });
  }

  async function handleSendTest() {
    setBodyTouched(true);
    form.setFieldMeta("subject", (meta) => ({ ...meta, isTouched: true }));
    await form.validateField("subject", "submit");

    const parsedSubject = campaignSubjectSchema.safeParse(form.state.values.subject);
    const nextBodyError = campaignBodyError(body);

    if (!parsedSubject.success || nextBodyError) return;

    setSendingTest(true);

    try {
      const result = await sendTestEmail({
        eventId,
        subject: parsedSubject.data,
        body,
      });

      if (result.status === "suppressed") {
        toast.error(emailSuppressionMessage(result.reason));

        return;
      }

      toast.success(`Test email sent to ${result.to}`);
    } catch (err) {
      toastError(err, "Could not send test email");
    } finally {
      setSendingTest(false);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setBodyTouched(true);
        void form.handleSubmit();
      }}
    >
      <Stack gap={4}>
        <form.AppField name="subject" validators={{ onSubmit: campaignSubjectSchema }}>
          {(field) => (
            <field.TextField
              ref={subjectRef}
              label="Subject"
              required
              endAddon={
                <ComposeVariableMenu
                  label="Insert variable in subject"
                  variables={variables}
                  onInsert={insertSubjectVariable}
                />
              }
            />
          )}
        </form.AppField>

        <Field invalid={bodyError !== undefined}>
          <FieldLabel id={bodyLabelId}>Message *</FieldLabel>
          <RichTextEditor
            ref={bodyEditorRef}
            value={body}
            required
            aria-labelledby={bodyLabelId}
            aria-describedby={bodyError ? bodyErrorId : undefined}
            invalid={bodyError !== undefined}
            onChange={(content) =>
              setBody(richTextFieldSchema.parse(content) ?? EMPTY_RICH_TEXT_CONTENT)
            }
            toolbarEnd={
              <ComposeVariableMenu
                label="Insert variable in message"
                variables={variables}
                inToolbar
                onInsert={(key) => bodyEditorRef.current?.insertText(`{{ ${key} }}`)}
              />
            }
          />
          {bodyError ? <FieldErrors id={bodyErrorId} errors={[bodyError]} /> : null}
        </Field>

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
          <Row gap={2}>
            <form.Subscribe selector={(state) => state.isSubmitting}>
              {(isSubmitting) => (
                <Button
                  type="button"
                  variant="outline"
                  disabled={sendingTest || isSubmitting}
                  onClick={() => void handleSendTest()}
                >
                  {sendingTest ? "Sending test…" : "Send test to me"}
                </Button>
              )}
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
          </Row>
        </Row>
      </Stack>
    </form>
  );
}

function ComposeVariableMenu({
  label,
  variables,
  onInsert,
  inToolbar = false,
}: {
  label: string;
  variables: TemplateVariable[];
  onInsert: (key: string) => void;
  inToolbar?: boolean;
}) {
  const selectedRef = useRef(false);

  const trigger = inToolbar ? (
    <ToolbarButton
      render={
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
        />
      }
    >
      <BracesIcon />
    </ToolbarButton>
  ) : (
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
  );

  return (
    <Menu>
      {trigger}
      <MenuPopup
        align="end"
        className="max-w-(--available-width)"
        finalFocus={() => {
          if (selectedRef.current) {
            selectedRef.current = false;

            return false;
          }

          return true;
        }}
      >
        {variables.map((variable) => (
          <MenuItem
            key={variable.key}
            onClick={() => {
              selectedRef.current = true;
              onInsert(variable.key);
            }}
          >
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
