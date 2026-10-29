import {
  accentColorToInt,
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

const DISCORD_WEBHOOK_HOSTS = new Set([
  "discord.com",
  "discordapp.com",
  "ptb.discord.com",
  "canary.discord.com",
]);

const DISCORD_WEBHOOK_PATH = /^\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w-]+$/;

const TITLE_LIMIT = 256;
const DESCRIPTION_LIMIT = 4_096;
const AUTHOR_LIMIT = 256;
const FOOTER_LIMIT = 2_048;
const USERNAME_LIMIT = 80;

const PARTICIPANT_NAME_LIMIT = 256;
const EVENT_NAME_LIMIT = 256;
const LOCATION_LIMIT = 256;
const WHEN_LIMIT = 128;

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

function escapeMarkdown(value: string): string {
  return value.replaceAll(/[\\*_~`|>()[\]<]/g, "\\$&");
}

function avatarUrl(brand: NotificationBrand): string | undefined {
  return brand.iconUrl ?? brand.logoUrl ?? undefined;
}

function authorFor(brand: NotificationBrand) {
  const iconUrl = avatarUrl(brand);
  const author: DiscordEmbed["author"] = { name: safeText(brand.name, AUTHOR_LIMIT) };

  if (iconUrl) author.icon_url = iconUrl;

  return author;
}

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

export function buildDiscordNotification(
  brand: NotificationBrand,
  event: NotificationEventFacts,
): DiscordWebhookPayload {
  const fields: DiscordEmbed["fields"] = [
    { name: "Event", value: safeText(event.name, EVENT_NAME_LIMIT), inline: false },
  ];

  const when = formatEventDates(event.startDate, event.endDate);

  if (when) fields.push({ name: "When", value: safeText(when, WHEN_LIMIT), inline: true });

  const where = event.location ? safeText(event.location, LOCATION_LIMIT) : "";

  if (where) fields.push({ name: "Where", value: where, inline: true });

  fields.push({
    name: notificationCountLabel(event.kind),
    value: String(notificationCount(event)),
    inline: true,
  });

  const embed: DiscordEmbed = {
    author: authorFor(brand),
    title: truncate(notificationHeading(event.kind), TITLE_LIMIT),
    description: truncate(
      `**${escapeMarkdown(safeText(event.participantName, PARTICIPANT_NAME_LIMIT))}** ${notificationVerb(event.kind)}`,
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

export function buildDiscordTestNotification(
  brand: NotificationBrand,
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
