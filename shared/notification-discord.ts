import {
  accentColorToInt,
  safeText,
  truncate,
  type NotificationBrand,
} from "./notification-content";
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
    footer: { text: truncate("Lectern", FOOTER_LIMIT) },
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
