import { useMutation } from "convex/react";
import { toast, toastError } from "@/lib/toast";
import { z } from "zod";
import { ChevronDownIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import {
  NOTIFICATION_EVENT_GROUPS,
  NOTIFICATION_EVENT_KEYS,
  notificationEventTypeSchema,
  NOTIFICATION_EVENT_ORDER,
  notificationEventDefinition,
  type NotificationEventType,
} from "@/shared/notification-events";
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
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardHeader, CardTitle, CardPanel } from "@/components/ui/card";
import type { NotificationRecord } from "@/features/notifications/notification-types";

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

  if (!isEventSelection(record)) throw new Error("Notification event selection is incomplete");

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

  function selectAll(selected: boolean) {
    onChange(eventSelection(() => selected));
  }

  return (
    <Stack gap={4}>
      <Row className="flex-wrap items-start justify-between gap-y-3">
        <Stack gap={1}>
          <Text className="text-sm font-medium text-foreground">Events</Text>
          <Text variant="muted" className="text-xs">
            Choose which activity sends a message.
          </Text>
        </Stack>
        <Row gap={1}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              onChange(eventSelection((kind) => notificationEventDefinition(kind).recommended))
            }
          >
            Recommended
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => selectAll(true)}
          >
            Select all
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => selectAll(false)}
          >
            Clear
          </Button>
        </Row>
      </Row>

      <Stack gap={3}>
        {NOTIFICATION_EVENT_GROUPS.map((group, index) => {
          const groupKinds = group.definitions.map((definition) => definition.kind);
          const groupSelected = groupKinds.filter((kind) => events[kind]).length;

          return (
            <Card
              key={group.key}
              render={<details open={index === 0} />}
              className="group/category"
            >
              <CardHeader
                render={
                  <summary
                    aria-label={`${group.label}: ${groupSelected} of ${groupKinds.length} selected`}
                  />
                }
                className="flex cursor-pointer list-none flex-row items-center justify-between gap-4 rounded-2xl p-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden"
              >
                <CardTitle render={<span />}>{group.label}</CardTitle>
                <Row gap={3}>
                  <Text variant="muted" className="text-xs tabular-nums">
                    {groupSelected} of {groupKinds.length} selected
                  </Text>
                  <ChevronDownIcon
                    aria-hidden="true"
                    size={16}
                    className="shrink-0 text-muted-foreground group-open/category:rotate-180"
                  />
                </Row>
              </CardHeader>
              <CardPanel className="px-5 pb-5">
                <Row gap={1}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 px-1.5 text-xs"
                    onClick={() => updateGroup(groupKinds, true)}
                  >
                    All
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 px-1.5 text-xs"
                    onClick={() => updateGroup(groupKinds, false)}
                    disabled={groupSelected === 0}
                  >
                    None
                  </Button>
                </Row>
                <div className="mt-3 flex flex-col gap-1">
                  {group.definitions.map((definition) => {
                    const id = `notification-event-${definition.kind}`;

                    return (
                      <Row key={definition.kind} className="items-start gap-3 py-2.5">
                        <Checkbox
                          id={id}
                          className="mt-0.5"
                          checked={events[definition.kind]}
                          onCheckedChange={(checked) => update(definition.kind, checked)}
                        />
                        <label
                          htmlFor={id}
                          className="flex cursor-pointer flex-col gap-1 text-sm leading-snug"
                        >
                          <span>{definition.label}</span>
                          <Text as="span" variant="caption" className="leading-relaxed">
                            {definition.description}
                          </Text>
                        </label>
                      </Row>
                    );
                  })}
                </div>
              </CardPanel>
            </Card>
          );
        })}
      </Stack>

      <Text variant="muted" className="text-xs">
        {selectedCount} events selected
      </Text>
      {selectedCount === 0 ? (
        <Text variant="muted" className="text-xs text-destructive">
          Choose at least one event.
        </Text>
      ) : null}
    </Stack>
  );
}

function NotificationFormFields() {
  const form = useAppFormContext({ defaultValues: notificationDraft(undefined) });

  return (
    <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)] lg:gap-12">
      <Stack gap={6}>
        <Stack gap={1}>
          <Text className="text-sm font-medium text-foreground">Destination</Text>
          <Text variant="muted" className="text-xs">
            Where should we send your notifications?
          </Text>
        </Stack>
        <form.AppField name="channel">
          {(field) => (
            <field.SelectField
              id="notification-channel"
              label="Channel"
              description="Choose where messages are delivered."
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
              description="Optional. Useful when you have more than one."
              maxLength={80}
            />
          )}
        </form.AppField>

        <form.Subscribe selector={(state) => state.values.channel}>
          {(channel) =>
            channel === "discord" ? (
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
            ) : channel === "pushover" ? (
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
            ) : (
              <form.AppField name="address">
                {(field) => (
                  <field.TextField
                    id="notification-email-address"
                    label="Email address"
                    placeholder="organiser@example.com"
                    description="We email a verification code to this address before sending notifications."
                    type="email"
                  />
                )}
              </form.AppField>
            )
          }
        </form.Subscribe>
      </Stack>

      <form.Subscribe selector={(state) => state.values.events}>
        {(events) => (
          <EventPicker events={events} onChange={(next) => form.setFieldValue("events", next)} />
        )}
      </form.Subscribe>
    </div>
  );
}

export function NotificationForm({ notification }: { notification?: NotificationRecord }) {
  const create = useMutation(api.notifications.manage.create);
  const update = useMutation(api.notifications.manage.update);
  const navigate = useNavigate();

  const form = useAppForm({
    defaultValues: notificationDraft(notification),
    validators: { onSubmit: notificationSchema },
    onSubmit: async ({ value }) => {
      try {
        const parsed = notificationSchema.parse(value);

        const args = {
          channel: parsed.channel,
          label: parsed.label || undefined,
          enabledEvents: NOTIFICATION_EVENT_ORDER.filter((kind) => parsed.events[kind]),
          webhookUrl: parsed.channel === "discord" ? parsed.webhookUrl : undefined,
          appToken: parsed.channel === "pushover" ? parsed.appToken : undefined,
          userKey: parsed.channel === "pushover" ? parsed.userKey : undefined,
          address: parsed.channel === "email" ? parsed.address : undefined,
        };

        if (notification) {
          await update({ notificationId: notification._id, ...args });
          toast.success("Notification saved");
        } else {
          await create(args);
          toast.success("Notification added");
        }

        form.reset(value);
        await navigate({ to: "/dashboard/settings/notifications", ignoreBlocker: true });
      } catch (err) {
        toastError(err, "Could not save the notification");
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
        <Row className="justify-end border-t pt-4">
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
