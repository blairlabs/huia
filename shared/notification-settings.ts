import { z } from "zod";
import { zid } from "convex-helpers/server/zod4";
import type { Doc } from "@/convex/_generated/dataModel";
import { NOTIFICATION_LABEL_MAX_CHARS } from "@/shared/limits";
import { verificationCodeSchema } from "@/shared/verification-code";
import { parseDiscordWebhookUrl } from "@/shared/notification-discord";
import { parseNotificationEmailAddress } from "@/shared/notification-email";
import {
  normalizeNotificationEvents,
  notificationEventTypeSchema,
} from "@/shared/notification-events";
import { parsePushoverCredential } from "@/shared/notification-pushover";
import { casesHandled } from "@/shared/defects";

/** Validate the delivery service selected for a single Notification. */
export const notificationChannelSchema = z.enum(["discord", "pushover", "email"]);

/** Stored destination details containing only the fields for the selected channel. */
export type NotificationConnection = Doc<"notifications">["connection"];

const notificationConnectionInputSchema = z.object({
  channel: notificationChannelSchema,
  webhookUrl: z.string().optional(),
  appToken: z.string().optional(),
  userKey: z.string().optional(),
  address: z.string().optional(),
});

/** Raw settings input that may omit connection fields or include fields for unselected channels. */
export type NotificationConnectionInput = z.infer<typeof notificationConnectionInputSchema>;

type NotificationConnectionField = Exclude<keyof NotificationConnectionInput, "channel">;

/** Normalised destination details on success, or one field-specific issue on failure. */
export type NotificationConnectionValidation =
  | { ok: true; connection: NotificationConnection }
  | { ok: false; field: NotificationConnectionField; error: string };

/** Validate only the selected channel's field syntax, checking the Pushover application token before the user key. */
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
      const appToken = parsePushoverCredential(input.appToken ?? "");

      if (!appToken) {
        return { ok: false, field: "appToken", error: "Enter a Pushover application token" };
      }

      const userKey = parsePushoverCredential(input.userKey ?? "");

      if (!userKey) return { ok: false, field: "userKey", error: "Enter a Pushover user key" };

      return { ok: true, connection: { channel: "pushover", appToken, userKey } };
    }

    case "email": {
      const address = parseNotificationEmailAddress(input.address ?? "");

      if (!address) return { ok: false, field: "address", error: "Enter an email address" };

      return { ok: true, connection: { channel: "email", address } };
    }

    default:
      return casesHandled(input.channel);
  }
}

/** Attach the connection error to its field in a Zod refinement without rewriting the input. */
export function addNotificationConnectionIssue(
  input: NotificationConnectionInput,
  ctx: z.RefinementCtx,
) {
  const validation = validateNotificationConnection(input);

  if (validation.ok) return;

  ctx.addIssue({ code: "custom", message: validation.error, path: [validation.field] });
}

/** Trim the display label before checking its length, without truncating it or rejecting blanks. */
export const notificationLabelSchema = z
  .string()
  .trim()
  .max(
    NOTIFICATION_LABEL_MAX_CHARS,
    `Keep the label under ${NOTIFICATION_LABEL_MAX_CHARS} characters`,
  );

/** Require a non-empty event selection and emit unique keys in catalogue order. */
export const notificationEventsSchema = z
  .array(notificationEventTypeSchema)
  .transform(normalizeNotificationEvents)
  .refine((events) => events.length > 0, "Choose at least one notification event");

const notificationSettingsFields = {
  ...notificationConnectionInputSchema.shape,
  label: notificationLabelSchema.optional(),
  enabledEvents: notificationEventsSchema,
};

/** Validate creation settings with an optional label, a non-empty selection and channel-specific connection fields. */
export const createNotificationArgs = z
  .object(notificationSettingsFields)
  .superRefine(addNotificationConnectionIssue);

/** Validate replacement settings for an existing Notification, not a partial patch, with the settings its form opened with as `opened`. */
export const updateNotificationArgs = z
  .object({
    notificationId: zid("notifications"),
    ...notificationSettingsFields,
    opened: z.object(notificationSettingsFields).optional(),
  })
  .superRefine(addNotificationConnectionIssue);

/** Validate a submitted code's format and the Notification ID it targets, without checking the code itself. */
export const verifyNotificationEmailArgs = z.object({
  notificationId: zid("notifications"),
  code: verificationCodeSchema,
});
