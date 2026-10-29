import { useMutation } from "convex/react";
import { toast } from "sonner";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { isDiscordWebhookUrl } from "@/convex/lib/notificationDiscord";
import { isPushoverAppToken, isPushoverUserKey } from "@/convex/lib/notificationPushover";
import type { NotificationEventType } from "@/convex/lib/notificationEvents";
import { useAppFormContext } from "@/components/forms/form";
import { FormDialog } from "@/components/dashboard/form-dialog";
import type { NotificationRecord } from "./types";

const notificationSchema = z
  .object({
    channel: z.enum(["discord", "pushover"]),
    label: z.string().trim().max(80, "Keep the label under 80 characters"),
    webhookUrl: z.string().trim(),
    appToken: z.string().trim(),
    userKey: z.string().trim(),
    registration: z.boolean(),
    waitlist: z.boolean(),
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

    if (!value.registration && !value.waitlist) {
      ctx.addIssue({
        code: "custom",
        path: ["registration"],
        message: "Choose at least one event",
      });
    }
  });

type NotificationDraft = z.input<typeof notificationSchema>;

function notificationDraft(notification: NotificationRecord | undefined): NotificationDraft {
  if (!notification) {
    return {
      channel: "discord",
      label: "",
      webhookUrl: "",
      appToken: "",
      userKey: "",
      registration: true,
      waitlist: true,
    };
  }

  const connection = notification.connection;

  return {
    channel: connection.channel,
    label: notification.label ?? "",
    webhookUrl: connection.channel === "discord" ? connection.webhookUrl : "",
    appToken: connection.channel === "pushover" ? connection.appToken : "",
    userKey: connection.channel === "pushover" ? connection.userKey : "",
    registration: notification.enabledEvents.includes("registration.created"),
    waitlist: notification.enabledEvents.includes("waitlist.joined"),
  };
}

function enabledEventsFor(draft: z.output<typeof notificationSchema>): NotificationEventType[] {
  const kinds: NotificationEventType[] = [];

  if (draft.registration) kinds.push("registration.created");

  if (draft.waitlist) kinds.push("waitlist.joined");

  return kinds;
}

function NotificationFormFields() {
  const form = useAppFormContext({ defaultValues: notificationDraft(undefined) });

  return (
    <>
      <form.AppField name="channel">
        {(field) => (
          <field.SelectField
            id="notification-channel"
            label="Channel"
            description="Choose where messages are delivered."
            options={[
              { label: "Discord webhook", value: "discord" },
              { label: "Pushover", value: "pushover" },
            ]}
          />
        )}
      </form.AppField>

      <form.AppField name="label">
        {(field) => (
          <field.TextField
            id="notification-label"
            label="Label"
            placeholder="For example, Events channel"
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
          ) : (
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
          )
        }
      </form.Subscribe>

      <form.AppField name="registration">
        {(field) => (
          <field.SwitchField
            id="notification-registrations"
            label="New registrations"
            description="Send when someone registers for an Event."
          />
        )}
      </form.AppField>

      <form.AppField name="waitlist">
        {(field) => (
          <field.SwitchField
            id="notification-waitlist"
            label="Waitlist signups"
            description="Send when someone joins an Event's Waitlist."
          />
        )}
      </form.AppField>
    </>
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
  const create = useMutation(api.notifications.create);
  const update = useMutation(api.notifications.update);

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={notification ? "Edit notification" : "Add notification"}
      contentClassName="sm:max-w-lg"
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
          enabledEvents: enabledEventsFor(parsed),
          webhookUrl: parsed.channel === "discord" ? parsed.webhookUrl : undefined,
          appToken: parsed.channel === "pushover" ? parsed.appToken : undefined,
          userKey: parsed.channel === "pushover" ? parsed.userKey : undefined,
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
