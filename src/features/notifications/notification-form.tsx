import { useMutation } from "convex/react";
import { toast, toastError } from "@/lib/toast";
import { z } from "zod";
import { InfoIcon } from "lucide-react";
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
import { Tooltip, TooltipPopup, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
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

function HelpTip({ label, description }: { label: string; description: string }) {
  return (
    <TooltipProvider delay={150}>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`About ${label}`}
              className="size-5 rounded-full text-muted-foreground hover:text-foreground"
            />
          }
        >
          <InfoIcon size={14} />
        </TooltipTrigger>
        <TooltipPopup side="top" className="max-w-64">
          {description}
        </TooltipPopup>
      </Tooltip>
    </TooltipProvider>
  );
}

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
    <Stack gap={2}>
      <Row className="flex-wrap justify-between">
        <Row gap={1}>
          <Text className="text-sm font-medium text-foreground">Events</Text>
          <HelpTip
            label="Events"
            description="Choose which activity sends a message to this Notification."
          />
        </Row>
        <Row gap={1}>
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

      <div>
        {NOTIFICATION_EVENT_GROUPS.map((group, index) => {
          const groupKinds = group.definitions.map((definition) => definition.kind);
          const groupSelected = groupKinds.filter((kind) => events[kind]).length;

          return (
            <section key={group.key} className={index === 0 ? undefined : "mt-4"}>
              <Row className="mb-1.5 justify-between">
                <Text className="text-xs font-medium text-muted-foreground">{group.label}</Text>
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
              </Row>
              <div className="grid gap-x-4 gap-y-0.5 sm:grid-cols-2">
                {group.definitions.map((definition) => {
                  const id = `notification-event-${definition.kind}`;

                  return (
                    <Row key={definition.kind} className="gap-1.5 py-0.5">
                      <Checkbox
                        id={id}
                        checked={events[definition.kind]}
                        onCheckedChange={(checked) => update(definition.kind, checked)}
                      />
                      <label htmlFor={id} className="cursor-pointer text-sm leading-snug">
                        {definition.label}
                      </label>
                      <HelpTip label={definition.label} description={definition.description} />
                    </Row>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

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
    <div className="grid gap-5 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
      <Stack gap={4}>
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
