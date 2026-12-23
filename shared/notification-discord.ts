import { accentColorToInt, safeText, truncate } from "@/shared/notification-content";
import type { NotificationBrand } from "@/shared/notification-content";
import type { NotificationMessage } from "@/convex/notifications/notificationMessage";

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

/** Discord embed for one Notification, with an ISO 8601 timestamp and an optional title link. */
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

/** Body posted to the configured Discord webhook, with mention handling set at the payload level. */
export type DiscordWebhookPayload = {
  username: string;
  avatar_url?: string;
  allowed_mentions: { parse: string[] };
  embeds: [DiscordEmbed];
};

function escapeMarkdown(value: string): string {
  return value.replaceAll(/[\\*_~`|>()[\]<]/g, String.raw`\$&`);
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

/** Return a canonical HTTPS Discord webhook URL, or `null` for invalid input including query strings and fragments. */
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

/** Render one branded embed with mentions disabled, interpreting the Notification timestamp as epoch milliseconds. */
export function buildDiscordNotification(
  brand: NotificationBrand,
  message: NotificationMessage,
): DiscordWebhookPayload {
  const description = message.person
    ? `**${escapeMarkdown(message.person)}** ${message.summary}`
    : message.summary;

  const embed: DiscordEmbed = {
    author: authorFor(brand),
    title: truncate(message.title, TITLE_LIMIT),
    description: truncate(description, DESCRIPTION_LIMIT),
    color: accentColorToInt(brand.accentColor),
    fields: message.fields.map((field) => ({
      name: safeText(field.label, 256),
      value: safeText(field.value, 1_024),
      inline: field.inline,
    })),
    footer: { text: truncate("Huia", FOOTER_LIMIT) },
    timestamp: new Date(message.timestamp).toISOString(),
  };

  if (message.url) embed.url = message.url;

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

/** Build a connection test without Event details, using the current time unless given epoch milliseconds. */
export function buildDiscordTestNotification(
  brand: NotificationBrand,
  timestamp = Date.now(),
): DiscordWebhookPayload {
  return buildDiscordNotification(brand, {
    title: "Test message",
    summary: `Discord is connected to ${safeText(brand.name, AUTHOR_LIMIT)}.`,
    fields: [],
    timestamp,
  });
}
