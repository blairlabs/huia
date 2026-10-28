import { HEX_COLOR } from "./color";
import type { DiscordWebhookEventType } from "./discordWebhookEvents";

// The only hosts Discord serves public webhooks from. Anything else is a
// look-alike host and must never receive a request.
const DISCORD_WEBHOOK_HOSTS = new Set([
  "discord.com",
  "discordapp.com",
  "ptb.discord.com",
  "canary.discord.com",
]);

const DISCORD_WEBHOOK_PATH = /^\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w-]+$/;

// Discord's default "blurple".
const DEFAULT_ACCENT_COLOR = 0x5865f2;

const TITLE_LIMIT = 256;
const DESCRIPTION_LIMIT = 4096;
const AUTHOR_LIMIT = 256;
const FOOTER_LIMIT = 2048;
const USERNAME_LIMIT = 80;

// Discord also caps the text across a whole embed at 6,000 characters. Keep the
// variable parts well inside that total: names, Event names and locations are
// all user input, and the fixed labels still need room.
const PARTICIPANT_NAME_LIMIT = 256;
const EVENT_NAME_LIMIT = 256;
const LOCATION_LIMIT = 256;
const WHEN_LIMIT = 128;

const eventDateFormat = new Intl.DateTimeFormat("en-NZ", {
  dateStyle: "full",
  timeZone: "UTC",
});

export type DiscordBrand = {
  name: string;
  accentColor?: string | null;
  iconUrl?: string | null;
  logoUrl?: string | null;
};

export type DiscordEventFacts = {
  kind: DiscordWebhookEventType;
  participantName: string;
  name: string;
  startDate?: number | null;
  endDate?: number | null;
  location?: string | null;
  registeredCount: number;
  waitlistCount: number;
  url?: string;
  timestamp?: number;
};

export type DiscordEmbed = {
  author: { name: string; icon_url?: string };
  title: string;
  description: string;
  url?: string;
  color: number;
  fields: Array<{ name: string; value: string; inline: boolean }>;
  thumbnail?: { url: string };
  footer: { text: string };
  timestamp: string;
};

export type DiscordWebhookPayload = {
  username: string;
  avatar_url?: string;
  allowed_mentions: { parse: string[] };
  embeds: DiscordEmbed[];
};

/** Discord's declared limits, applied after cleaning the value. */
function truncate(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;

  return `${value.slice(0, maxLength - 1)}…`;
}

/** Drops control characters and trims, so a pasted name cannot break the embed. */
function clean(value: string): string {
  let cleaned = "";

  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    cleaned += code < 32 || code === 127 ? " " : character;
  }

  return cleaned.trim();
}

/** Escapes Discord markdown so a name cannot style, link or mask the message. */
function escapeMarkdown(value: string): string {
  return value.replaceAll(/[\\*_~`|>()[\]<]/g, "\\$&");
}

function safeText(value: string, maxLength: number): string {
  return truncate(clean(value), maxLength);
}

function isSameUtcCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  );
}

/**
 * Formats an Event's inclusive date range as UTC calendar days. Event dates are
 * timezone-free, so the Organisation's time zone must not shift them.
 */
export function formatEventDates(start?: number | null, end?: number | null): string | null {
  if (start && end) {
    const startDate = new Date(start);
    const endDate = new Date(end);

    if (isSameUtcCalendarDay(startDate, endDate)) return eventDateFormat.format(startDate);

    // An Event can be saved with its end before its start. `formatRange` throws
    // on reversed dates, which would silently stop every notification; show the
    // start day instead so the message still goes out.
    if (endDate < startDate) return eventDateFormat.format(startDate);

    return eventDateFormat.formatRange(startDate, endDate);
  }

  const only = start ?? end;

  return only ? eventDateFormat.format(new Date(only)) : null;
}

/** A `#rrggbb` accent as Discord's integer colour, or Discord blurple. */
export function accentColorToInt(accent?: string | null): number {
  if (!accent || !HEX_COLOR.test(accent)) return DEFAULT_ACCENT_COLOR;

  return Number.parseInt(accent.slice(1), 16);
}

/**
 * Validates and normalises a Discord webhook URL. This is both the settings
 * form check and the server-side SSRF guard: only Discord's own webhook path
 * may receive a request.
 */
export function parseDiscordWebhookUrl(value: string): string | null {
  const trimmed = value.trim();

  if (!trimmed) return null;

  let url: URL;

  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  if (url.protocol !== "https:") return null;

  if (url.username || url.password || url.port) return null;

  if (url.search || url.hash) return null;

  if (!DISCORD_WEBHOOK_HOSTS.has(url.hostname)) return null;

  if (!DISCORD_WEBHOOK_PATH.test(url.pathname)) return null;

  return `${url.origin}${url.pathname}`;
}

export function isDiscordWebhookUrl(value: string): boolean {
  return parseDiscordWebhookUrl(value) !== null;
}

function avatarUrl(brand: DiscordBrand): string | undefined {
  return brand.iconUrl ?? brand.logoUrl ?? undefined;
}

function authorFor(brand: DiscordBrand) {
  const iconUrl = avatarUrl(brand);
  const author: DiscordEmbed["author"] = { name: safeText(brand.name, AUTHOR_LIMIT) };

  if (iconUrl) author.icon_url = iconUrl;

  return author;
}

/** The safe embed for one registration or waitlist join. */
export function buildDiscordWebhookPayload(
  brand: DiscordBrand,
  event: DiscordEventFacts,
): DiscordWebhookPayload {
  const title = event.kind === "registration.created" ? "New registration" : "New waitlist signup";

  const verb = event.kind === "registration.created" ? "registered" : "joined the waitlist";

  const countLabel = event.kind === "registration.created" ? "Registrations" : "Waitlist";

  const count = event.kind === "registration.created" ? event.registeredCount : event.waitlistCount;

  const fields: DiscordEmbed["fields"] = [
    { name: "Event", value: safeText(event.name, EVENT_NAME_LIMIT), inline: false },
  ];

  const when = formatEventDates(event.startDate, event.endDate);

  if (when) fields.push({ name: "When", value: safeText(when, WHEN_LIMIT), inline: true });

  const where = event.location ? safeText(event.location, LOCATION_LIMIT) : "";

  if (where) fields.push({ name: "Where", value: where, inline: true });

  fields.push({ name: countLabel, value: String(count), inline: true });

  const embed: DiscordEmbed = {
    author: authorFor(brand),
    title: truncate(title, TITLE_LIMIT),
    description: truncate(
      `**${escapeMarkdown(safeText(event.participantName, PARTICIPANT_NAME_LIMIT))}** ${verb}`,
      DESCRIPTION_LIMIT,
    ),
    color: accentColorToInt(brand.accentColor),
    fields,
    footer: { text: truncate("Lectern", FOOTER_LIMIT) },
    timestamp: new Date(event.timestamp ?? Date.now()).toISOString(),
  };

  if (event.url) embed.url = event.url;

  if (brand.logoUrl) embed.thumbnail = { url: brand.logoUrl };

  const payload: DiscordWebhookPayload = {
    username: safeText(brand.name, USERNAME_LIMIT),
    allowed_mentions: { parse: [] },
    embeds: [embed],
  };

  const avatar = avatarUrl(brand);

  if (avatar) payload.avatar_url = avatar;

  return payload;
}

/** The "Send test message" embed. It carries no Event or participant data. */
export function buildDiscordTestPayload(
  brand: DiscordBrand,
  timestamp = Date.now(),
): DiscordWebhookPayload {
  const embed: DiscordEmbed = {
    author: authorFor(brand),
    title: truncate("Test message", TITLE_LIMIT),
    description: truncate(
      `Discord is connected to **${escapeMarkdown(safeText(brand.name, AUTHOR_LIMIT))}**.`,
      DESCRIPTION_LIMIT,
    ),
    color: accentColorToInt(brand.accentColor),
    fields: [],
    footer: { text: truncate("Lectern", FOOTER_LIMIT) },
    timestamp: new Date(timestamp).toISOString(),
  };

  const payload: DiscordWebhookPayload = {
    username: safeText(brand.name, USERNAME_LIMIT),
    allowed_mentions: { parse: [] },
    embeds: [embed],
  };

  const avatar = avatarUrl(brand);

  if (avatar) payload.avatar_url = avatar;

  if (brand.logoUrl) embed.thumbnail = { url: brand.logoUrl };

  return payload;
}
