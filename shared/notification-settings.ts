import { z } from "zod";
import { zid } from "convex-helpers/server/zod4";
import { NOTIFICATION_LABEL_MAX_CHARS } from "./limits";
import { parseDiscordWebhookUrl } from "./notification-discord";
import { parseNotificationEmailAddress } from "./notification-email";
import { normalizeNotificationEvents, notificationEventTypeSchema } from "./notification-events";
import { parsePushoverAppToken, parsePushoverUserKey } from "./notification-pushover";

export const notificationChannelSchema = z.enum(["discord", "pushover", "email"]);

export type NotificationChannel = z.infer<typeof notificationChannelSchema>;

export type NotificationConnection =
  | { channel: "discord"; webhookUrl: string }
  | { channel: "pushover"; appToken: string; userKey: string }
  | { channel: "email"; address: string };

export type NotificationConnectionInput = {
  channel: NotificationChannel;
  webhookUrl?: string;
  appToken?: string;
  userKey?: string;
  address?: string;
};

type NotificationConnectionField = Exclude<keyof NotificationConnectionInput, "channel">;

export type NotificationConnectionValidation =
  | { ok: true; connection: NotificationConnection }
  | { ok: false; field: NotificationConnectionField; error: string };

export function validateNotificationConnection(
  input: NotificationConnectionInput,
): NotificationConnectionValidation {
  switch (input.channel) {
    case "discord": {
      const webhookUrl = parseDiscordWebhookUrl(input.webhookUrl ?? "");

      if (!webhookUrl) {
        return { ok: false, field: "webhookUrl", error: "Enter a Discord webhook URL" };
      }

      return { ok: true, connection: { channel: "discord", webhookUrl } };
    }

    case "pushover": {
      const appToken = parsePushoverAppToken(input.appToken ?? "");

      if (!appToken) {
        return { ok: false, field: "appToken", error: "Enter a Pushover application token" };
      }

      const userKey = parsePushoverUserKey(input.userKey ?? "");

      if (!userKey) return { ok: false, field: "userKey", error: "Enter a Pushover user key" };

      return { ok: true, connection: { channel: "pushover", appToken, userKey } };
    }

    case "email": {
      const address = parseNotificationEmailAddress(input.address ?? "");

      if (!address) return { ok: false, field: "address", error: "Enter an email address" };

      return { ok: true, connection: { channel: "email", address } };
    }
  }
}

export function addNotificationConnectionIssue(
  input: NotificationConnectionInput,
  ctx: z.RefinementCtx,
) {
  const validation = validateNotificationConnection(input);

  if (validation.ok) return;

  ctx.addIssue({ code: "custom", message: validation.error, path: [validation.field] });
}

export const notificationLabelSchema = z
  .string()
  .trim()
  .max(
    NOTIFICATION_LABEL_MAX_CHARS,
    `Keep the label under ${NOTIFICATION_LABEL_MAX_CHARS} characters`,
  );

export const notificationEventsSchema = z
  .array(notificationEventTypeSchema)
  .transform(normalizeNotificationEvents)
  .refine((events) => events.length > 0, "Choose at least one notification event");

const notificationSettingsFields = {
  channel: notificationChannelSchema,
  label: notificationLabelSchema.optional(),
  enabledEvents: notificationEventsSchema,
  webhookUrl: z.string().optional(),
  appToken: z.string().optional(),
  userKey: z.string().optional(),
  address: z.string().optional(),
};

export const createNotificationArgs = z
  .object(notificationSettingsFields)
  .superRefine(addNotificationConnectionIssue);

export const updateNotificationArgs = z
  .object({ notificationId: zid("notifications"), ...notificationSettingsFields })
  .superRefine(addNotificationConnectionIssue);

export const NOTIFICATION_VERIFICATION_CODE_LENGTH = 6;

export const notificationVerificationCodeSchema = z
  .string()
  .trim()
  .regex(
    new RegExp(`^\\d{${NOTIFICATION_VERIFICATION_CODE_LENGTH}}$`, "u"),
    `Enter the ${NOTIFICATION_VERIFICATION_CODE_LENGTH}-digit code from the verification email`,
  );

export const verifyNotificationEmailArgs = z.object({
  notificationId: zid("notifications"),
  code: notificationVerificationCodeSchema,
});
