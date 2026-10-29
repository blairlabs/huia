import {
  formatEventDates,
  notificationCount,
  notificationCountLabel,
  notificationHeading,
  notificationVerb,
  safeText,
  truncate,
  type NotificationBrand,
  type NotificationEventFacts,
} from "./notificationContent";

export const PUSHOVER_ENDPOINT = "https://api.pushover.net/1/messages.json";

const PUSHOVER_CREDENTIAL = /^[a-z0-9]{30}$/i;

const TITLE_LIMIT = 250;
const MESSAGE_LIMIT = 1_024;
const URL_LIMIT = 512;
const URL_TITLE_LIMIT = 100;
const BRAND_LIMIT = 256;
const PARTICIPANT_NAME_LIMIT = 256;
const EVENT_NAME_LIMIT = 256;
const LOCATION_LIMIT = 256;
const WHEN_LIMIT = 128;

export type PushoverCredentials = {
  appToken: string;
  userKey: string;
};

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

export function parsePushoverCredential(value: string): string | null {
  const trimmed = value.trim();

  return PUSHOVER_CREDENTIAL.test(trimmed) ? trimmed : null;
}

export function parsePushoverAppToken(value: string): string | null {
  return parsePushoverCredential(value);
}

export function parsePushoverUserKey(value: string): string | null {
  return parsePushoverCredential(value);
}

export function isPushoverAppToken(value: string): boolean {
  return parsePushoverAppToken(value) !== null;
}

export function isPushoverUserKey(value: string): boolean {
  return parsePushoverUserKey(value) !== null;
}

function testTitle(brand: NotificationBrand): string {
  return truncate(`${safeText(brand.name, BRAND_LIMIT)}: test notification`, TITLE_LIMIT);
}

function eventTitle(brand: NotificationBrand, kind: NotificationEventFacts["kind"]): string {
  return truncate(
    `${safeText(brand.name, BRAND_LIMIT)}: ${notificationHeading(kind)}`,
    TITLE_LIMIT,
  );
}

export function buildPushoverNotification(
  credentials: PushoverCredentials,
  brand: NotificationBrand,
  event: NotificationEventFacts,
): PushoverMessage {
  const lines = [
    `${safeText(event.participantName, PARTICIPANT_NAME_LIMIT)} ${notificationVerb(event.kind)}.`,
    "",
    `Event: ${safeText(event.name, EVENT_NAME_LIMIT)}`,
  ];

  const when = formatEventDates(event.startDate, event.endDate);

  if (when) lines.push(`When: ${safeText(when, WHEN_LIMIT)}`);

  const where = event.location ? safeText(event.location, LOCATION_LIMIT) : "";

  if (where) lines.push(`Where: ${where}`);

  lines.push(`${notificationCountLabel(event.kind)}: ${notificationCount(event)}`);

  const message: PushoverMessage = {
    token: credentials.appToken,
    user: credentials.userKey,
    title: eventTitle(brand, event.kind),
    message: truncate(cleanLines(lines), MESSAGE_LIMIT),
    timestamp: Math.floor((event.timestamp ?? Date.now()) / 1_000),
    priority: 0,
  };

  if (event.url) {
    message.url = truncate(event.url, URL_LIMIT);
    message.url_title = truncate("Open dashboard", URL_TITLE_LIMIT);
  }

  return message;
}

export function buildPushoverTestNotification(
  credentials: PushoverCredentials,
  brand: NotificationBrand,
  timestamp = Date.now(),
): PushoverMessage {
  return {
    token: credentials.appToken,
    user: credentials.userKey,
    title: testTitle(brand),
    message: truncate(
      `Pushover is connected to ${safeText(brand.name, BRAND_LIMIT)}.`,
      MESSAGE_LIMIT,
    ),
    timestamp: Math.floor(timestamp / 1_000),
    priority: 0,
  };
}

function cleanLines(lines: readonly string[]): string {
  return lines
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();
}
