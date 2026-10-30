import { useMutation } from "convex/react";
import { toast } from "sonner";
import { z } from "zod";
import { HugeiconsIcon } from "@hugeicons/react";
import { InformationCircleIcon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import {
  NOTIFICATION_EVENT_GROUPS,
  NOTIFICATION_EVENT_KEYS,
  NOTIFICATION_EVENT_ORDER,
  notificationEventDefinition,
  type NotificationEventType,
} from "@/shared/notification-events";
import { isDiscordWebhookUrl } from "@/shared/notification-discord";
import { isNotificationEmailAddress } from "@/shared/notification-email";
import { isPushoverAppToken, isPushoverUserKey } from "@/shared/notification-pushover";
import { useAppFormContext } from "@/components/forms/form";
import { FormDialog } from "@/components/form-dialog";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { NotificationRecord } from "@/features/notifications/notification-types";

const notificationSchema = z
  .object({
    channel: z.enum(["discord", "pushover", "email"]),
    label: z.string().trim().max(80, "Keep the label under 80 characters"),
    webhookUrl: z.string().trim(),
    appToken: z.string().trim(),
    userKey: z.string().trim(),
    address: z.string().trim(),
    events: z.record(z.enum(NOTIFICATION_EVENT_KEYS), z.boolean()),
  })
  .superRefine((value, ctx) => {
    if (value.channel === "discord" && !isDiscordWebhookUrl(value.webhookUrl)) {
      ctx.addIssue({
        code: "custom",
        path: ["webhookUrl"],
        message: "Enter a Discord webhook URL",
      });
    }

    if (value.channel === "pushover") {
      if (!isPushoverAppToken(value.appToken)) {
        ctx.addIssue({
          code: "custom",
          path: ["appToken"],
          message: "Enter a 30-character Pushover application token",
        });
      }

      if (!isPushoverUserKey(value.userKey)) {
        ctx.addIssue({
          code: "custom",
          path: ["userKey"],
          message: "Enter a 30-character Pushover user key",
        });
      }
    }

    if (value.channel === "email" && !isNotificationEmailAddress(value.address)) {
      ctx.addIssue({
        code: "custom",
        path: ["address"],
        message: "Enter an email address",
      });
    }

    if (!Object.values(value.events).some(Boolean)) {
      ctx.addIssue({
        code: "custom",
        path: ["events"],
        message: "Choose at least one event",
      });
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
          <HugeiconsIcon icon={InformationCircleIcon} size={14} />
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-64">
          {description}
        </TooltipContent>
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Text className="text-sm font-medium text-foreground">Events</Text>
          <HelpTip
            label="Events"
            description="Choose which activity sends a message to this Notification."
          />
        </div>
        <div className="flex items-center gap-1">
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
        </div>
      </div>

      <div className="sm:max-h-[min(60vh,26rem)] sm:overflow-y-auto sm:pr-1">
        {NOTIFICATION_EVENT_GROUPS.map((group, index) => {
          const groupKinds = group.definitions.map((definition) => definition.kind);
          const groupSelected = groupKinds.filter((kind) => events[kind]).length;

          return (
            <section key={group.key} className={index === 0 ? undefined : "mt-4"}>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <Text className="text-xs font-medium text-muted-foreground">{group.label}</Text>
                <div className="flex items-center gap-1">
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
                </div>
              </div>
              <div className="grid gap-x-4 gap-y-0.5 sm:grid-cols-2">
                {group.definitions.map((definition) => {
                  const id = `notification-event-${definition.kind}`;

                  return (
                    <div key={definition.kind} className="flex items-center gap-1.5 py-0.5">
                      <Checkbox
                        id={id}
                        checked={events[definition.kind]}
                        onCheckedChange={(checked) => update(definition.kind, checked)}
                      />
                      <label htmlFor={id} className="cursor-pointer text-sm leading-snug">
                        {definition.label}
                      </label>
                      <HelpTip label={definition.label} description={definition.description} />
                    </div>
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

export function NotificationDialog({
  open,
  onOpenChange,
  notification,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  notification?: NotificationRecord;
}) {
  const create = useMutation(api.notifications.manage.create);
  const update = useMutation(api.notifications.manage.update);

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={notification ? "Edit notification" : "Add notification"}
      contentClassName="sm:max-w-3xl"
      submitLabel={notification ? "Save notification" : "Add notification"}
      errorLabel="Could not save the notification"
      requireDirty={Boolean(notification)}
      defaultValues={notificationDraft(notification)}
      getDefaultValues={() => notificationDraft(notification)}
      validators={{ onSubmit: notificationSchema }}
      onSubmit={async ({ value }) => {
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

          return;
        }

        await create(args);
        toast.success("Notification added");
      }}
    >
      <NotificationFormFields />
    </FormDialog>
  );
}
