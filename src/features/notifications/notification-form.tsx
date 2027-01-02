import { useState } from "react";
import { useMutation } from "convex/react";
import { toast, toastError } from "@/lib/toast";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import {
  NOTIFICATION_EVENT_GROUPS,
  NOTIFICATION_EVENT_KEYS,
  notificationEventTypeSchema,
  NOTIFICATION_EVENT_ORDER,
  notificationEventDefinition,
} from "@/shared/notification-events";
import type { NotificationEventType } from "@/shared/notification-events";
import {
  addNotificationConnectionIssue,
  notificationChannelSchema,
  notificationEventsSchema,
  notificationLabelSchema,
} from "@/shared/notification-settings";
import { useAppForm, useAppFormContext } from "@/components/forms/form";
import { Link, useNavigate } from "@tanstack/react-router";
import { UnsavedChangesGuard } from "@/components/forms/unsaved-changes-guard";
import { Stack, Row } from "@/components/layout";
import { IconText } from "@/components/icon-text";
import { Text } from "@/components/text";
import { SettingsSection } from "@/components/settings/settings-layout";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Accordion,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "@/components/ui/accordion";
import type { NotificationRecord } from "@/features/notifications/notification-types";
import { shouldNeverHappen } from "@/shared/defects";
import { parseValidated } from "@/lib/schema-validator";

const notificationSchema = z
  .object({
    channel: notificationChannelSchema,
    label: notificationLabelSchema,
    webhookUrl: z.string().trim(),
    appToken: z.string().trim(),
    userKey: z.string().trim(),
    address: z.string().trim(),
    events: z.record(notificationEventTypeSchema, z.boolean()),
  })
  .superRefine((value, ctx) => {
    addNotificationConnectionIssue(value, ctx);

    const enabledEvents = NOTIFICATION_EVENT_ORDER.filter((kind) => value.events[kind]);

    for (const issue of notificationEventsSchema.safeParse(enabledEvents).error?.issues ?? []) {
      ctx.addIssue({ code: "custom", path: ["events"], message: issue.message });
    }
  });

type NotificationDraft = z.input<typeof notificationSchema>;

type EventSelection = Record<NotificationEventType, boolean>;

function isEventSelection(value: Record<string, boolean | undefined>): value is EventSelection {
  return NOTIFICATION_EVENT_KEYS.every((kind) => value[kind] !== undefined);
}

function eventSelection(source: (kind: NotificationEventType) => boolean): EventSelection {
  const record = Object.fromEntries(NOTIFICATION_EVENT_KEYS.map((kind) => [kind, source(kind)]));

  if (!isEventSelection(record)) shouldNeverHappen("Notification event selection is incomplete");

  return record;
}

function notificationDraft(notification: NotificationRecord | undefined): NotificationDraft {
  if (!notification) {
    return {
      channel: "discord",
      label: "",
      webhookUrl: "",
      appToken: "",
      userKey: "",
      address: "",
      events: eventSelection((kind) => notificationEventDefinition(kind).recommended),
    };
  }

  const connection = notification.connection;

  return {
    channel: connection.channel,
    label: notification.label ?? "",
    webhookUrl: connection.channel === "discord" ? connection.webhookUrl : "",
    appToken: connection.channel === "pushover" ? connection.appToken : "",
    userKey: connection.channel === "pushover" ? connection.userKey : "",
    address: connection.channel === "email" ? connection.address : "",
    events: eventSelection((kind) => notification.enabledEvents.includes(kind)),
  };
}

function notificationSettings(draft: NotificationDraft) {
  return {
    channel: draft.channel,
    label: draft.label || undefined,
    enabledEvents: NOTIFICATION_EVENT_ORDER.filter((kind) => draft.events[kind]),
    webhookUrl: draft.channel === "discord" ? draft.webhookUrl : undefined,
    appToken: draft.channel === "pushover" ? draft.appToken : undefined,
    userKey: draft.channel === "pushover" ? draft.userKey : undefined,
    address: draft.channel === "email" ? draft.address : undefined,
  };
}

function EventPicker({
  events,
  onChange,
}: {
  events: EventSelection;
  onChange: (events: EventSelection) => void;
}) {
  const selectedCount = NOTIFICATION_EVENT_ORDER.filter((kind) => events[kind]).length;

  function update(kind: NotificationEventType, selected: boolean) {
    onChange({ ...events, [kind]: selected });
  }

  function updateGroup(kinds: readonly NotificationEventType[], selected: boolean) {
    const next = { ...events };

    for (const kind of kinds) next[kind] = selected;

    onChange(next);
  }

  return (
    <SettingsSection
      title="Events"
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={NOTIFICATION_EVENT_ORDER.every(
            (kind) => events[kind] === notificationEventDefinition(kind).recommended,
          )}
          onClick={() =>
            onChange(eventSelection((kind) => notificationEventDefinition(kind).recommended))
          }
        >
          Use recommended
        </Button>
      }
    >
      <Stack gap={3}>
        {selectedCount === 0 ? <Alert variant="error">Choose at least one event.</Alert> : null}
        <Card>
          <Accordion
            multiple
            defaultValue={NOTIFICATION_EVENT_GROUPS.slice(0, 1).map((group) => group.key)}
          >
            {NOTIFICATION_EVENT_GROUPS.map((group) => {
              const groupKinds = group.definitions.map((definition) => definition.kind);
              const groupSelected = groupKinds.filter((kind) => events[kind]).length;

              return (
                <AccordionItem key={group.key} value={group.key} className="px-4">
                  <AccordionTrigger className="items-center">
                    <span className="flex-1">{group.label}</span>
                    <Text as="span" variant="caption" className="font-normal tabular-nums">
                      {groupSelected} of {groupKinds.length} selected
                    </Text>
                  </AccordionTrigger>
                  <AccordionPanel className="text-foreground">
                    <Row gap={1}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Select all ${group.label} events`}
                        disabled={groupSelected === groupKinds.length}
                        onClick={() => updateGroup(groupKinds, true)}
                      >
                        Select all
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Clear ${group.label} events`}
                        onClick={() => updateGroup(groupKinds, false)}
                        disabled={groupSelected === 0}
                      >
                        Clear
                      </Button>
                    </Row>
                    <Stack gap={1} className="mt-3">
                      {group.definitions.map((definition) => (
                        <Label
                          key={definition.kind}
                          className="py-2.5 font-normal leading-snug sm:text-sm"
                        >
                          <IconText
                            icon={
                              <Checkbox
                                checked={events[definition.kind]}
                                onCheckedChange={(checked) => update(definition.kind, checked)}
                              />
                            }
                            className="gap-3"
                          >
                            <Stack gap={1}>
                              <span>{definition.label}</span>
                              <Text as="span" variant="caption" className="leading-relaxed">
                                {definition.description}
                              </Text>
                            </Stack>
                          </IconText>
                        </Label>
                      ))}
                    </Stack>
                  </AccordionPanel>
                </AccordionItem>
              );
            })}
          </Accordion>
        </Card>
      </Stack>
    </SettingsSection>
  );
}

function NotificationFormFields() {
  const form = useAppFormContext({ defaultValues: notificationDraft(undefined) });

  return (
    <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)] lg:gap-12">
      <SettingsSection title="Destination">
        <Stack gap={6}>
          <form.AppField name="channel">
            {(field) => (
              <field.SelectField
                id="notification-channel"
                label="Channel"
                options={[
                  { label: "Discord webhook", value: "discord" },
                  { label: "Pushover", value: "pushover" },
                  { label: "Email", value: "email" },
                ]}
              />
            )}
          </form.AppField>

          <form.AppField name="label">
            {(field) => (
              <field.TextField
                id="notification-label"
                label="Label"
                placeholder="Events channel"
                maxLength={80}
              />
            )}
          </form.AppField>

          <form.Subscribe selector={(state) => state.values.channel}>
            {(channel) => (
              <>
                {channel === "discord" ? (
                  <form.AppField name="webhookUrl">
                    {(field) => (
                      <field.TextField
                        id="notification-webhook-url"
                        label="Discord webhook URL"
                        placeholder="https://discord.com/api/webhooks/…"
                        description="Find it in the Discord channel's settings → Integrations → Webhooks."
                        type="url"
                      />
                    )}
                  </form.AppField>
                ) : null}
                {channel === "pushover" ? (
                  <>
                    <form.AppField name="appToken">
                      {(field) => (
                        <field.TextField
                          id="notification-pushover-app-token"
                          label="Pushover application token"
                          placeholder="30 characters"
                          description="Create an application in Pushover to get its application token."
                          type="password"
                          maxLength={30}
                        />
                      )}
                    </form.AppField>
                    <form.AppField name="userKey">
                      {(field) => (
                        <field.TextField
                          id="notification-pushover-user-key"
                          label="Pushover user key"
                          placeholder="30 characters"
                          description="Find your user key on Pushover's dashboard after signing in."
                          type="password"
                          maxLength={30}
                        />
                      )}
                    </form.AppField>
                  </>
                ) : null}
                {channel === "email" ? (
                  <form.AppField name="address">
                    {(field) => (
                      <field.TextField
                        id="notification-email-address"
                        label="Email address"
                        placeholder="organiser@example.com"
                        description="We email a verification code to this address before sending messages."
                        type="email"
                      />
                    )}
                  </form.AppField>
                ) : null}
              </>
            )}
          </form.Subscribe>
        </Stack>
      </SettingsSection>

      <form.Subscribe selector={(state) => state.values.events}>
        {(events) => (
          <EventPicker events={events} onChange={(next) => form.setFieldValue("events", next)} />
        )}
      </form.Subscribe>
    </div>
  );
}

/**
 * Form for creating or updating a Notification's channel connection, optional label and enabled
 * events, sending only the fields for the selected channel and guarding unsaved changes.
 */
export function NotificationForm({ notification }: { notification?: NotificationRecord }) {
  const create = useMutation(api.notifications.manage.create);
  const update = useMutation(api.notifications.manage.update);
  const navigate = useNavigate();

  const [openedValues] = useState(() => notificationDraft(notification));

  const form = useAppForm({
    defaultValues: openedValues,
    validators: { onSubmit: notificationSchema },
    onSubmit: async ({ value }) => {
      try {
        const parsed = parseValidated(notificationSchema, value);

        const args = notificationSettings(parsed);

        if (notification) {
          await update({
            notificationId: notification._id,
            ...args,
            opened: notificationSettings(openedValues),
          });
          toast.success("Notification saved");
        } else {
          await create(args);
          toast.success("Notification added");
        }

        form.reset(value);
        await navigate({ to: "/dashboard/settings/notifications", ignoreBlocker: true });
      } catch (cause) {
        toastError(cause, "Could not save the notification. Try again.");
      }
    },
  });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
      className="flex flex-col gap-6"
    >
      <form.AppForm>
        <NotificationFormFields />
        <Row className="justify-end pt-4">
          <Button variant="ghost" render={<Link to="/dashboard/settings/notifications" />}>
            Cancel
          </Button>
          <form.SubmitButton pendingLabel="Saving…" requireDirty={Boolean(notification)}>
            {notification ? "Save notification" : "Add notification"}
          </form.SubmitButton>
        </Row>
        <form.Subscribe selector={(state) => state.isDirty}>
          {(isDirty) => <UnsavedChangesGuard when={isDirty} onDiscard={() => form.reset()} />}
        </form.Subscribe>
      </form.AppForm>
    </form>
  );
}
