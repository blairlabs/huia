import { safeText, truncate } from "@/shared/notification-content";
import type { NotificationBrand } from "@/shared/notification-content";
import type { NotificationMessage } from "@/convex/notifications/notificationMessage";

/** POST destination for both live and test Pushover Notifications. */
export const PUSHOVER_ENDPOINT = "https://api.pushover.net/1/messages.json";

const PUSHOVER_CREDENTIAL = /^[a-z0-9]{30}$/i;

const TITLE_LIMIT = 250;
const MESSAGE_LIMIT = 1_024;
const URL_LIMIT = 512;
const URL_TITLE_LIMIT = 100;
const BRAND_LIMIT = 256;
const PERSON_LIMIT = 256;

/** Pair the sending application's token with the destination's user key. */
export type PushoverCredentials = {
  appToken: string;
  userKey: string;
};

/** Pushover API request body, including credentials and a timestamp in Unix seconds. */
export type PushoverMessage = {
  token: string;
  user: string;
  title: string;
  message: string;
  timestamp: number;
  priority: number;
  url?: string;
  url_title?: string;
};

/** Trim either credential and return it only if it has the required 30 ASCII alphanumeric characters. */
export function parsePushoverCredential(value: string): string | null {
  const trimmed = value.trim();

  return PUSHOVER_CREDENTIAL.test(trimmed) ? trimmed : null;
}

/** Return the trimmed application token or null for invalid syntax, without checking it with Pushover. */
export function parsePushoverAppToken(value: string): string | null {
  return parsePushoverCredential(value);
}

/** Return the trimmed destination key or null for invalid syntax, without checking it with Pushover. */
export function parsePushoverUserKey(value: string): string | null {
  return parsePushoverCredential(value);
}

function messageBody(message: NotificationMessage): string {
  const intro = message.person
    ? `${safeText(message.person, PERSON_LIMIT)} ${message.summary}`
    : message.summary;

  if (message.fields.length === 0) return intro;

  return [intro, "", ...message.fields.map((field) => `${field.label}: ${field.value}`)].join("\n");
}

/** Build a normal-priority push, flooring epoch milliseconds to seconds and truncating URLs at the Pushover limit. */
export function buildPushoverNotification(
  credentials: PushoverCredentials,
  brand: NotificationBrand,
  message: NotificationMessage,
): PushoverMessage {
  const payload: PushoverMessage = {
    token: credentials.appToken,
    user: credentials.userKey,
    title: truncate(`${safeText(brand.name, BRAND_LIMIT)}: ${message.title}`, TITLE_LIMIT),
    message: truncate(messageBody(message), MESSAGE_LIMIT),
    timestamp: Math.floor(message.timestamp / 1_000),
    priority: 0,
  };

  if (message.url) {
    payload.url = truncate(message.url, URL_LIMIT);
    payload.url_title = truncate("Open dashboard", URL_TITLE_LIMIT);
  }

  return payload;
}

/** Build a connection test without Event details, using the current time unless given epoch milliseconds. */
export function buildPushoverTestNotification(
  credentials: PushoverCredentials,
  brand: NotificationBrand,
  timestamp = Date.now(),
): PushoverMessage {
  return buildPushoverNotification(credentials, brand, {
    title: "test notification",
    summary: `Pushover is connected to ${safeText(brand.name, BRAND_LIMIT)}.`,
    fields: [],
    timestamp,
  });
}
