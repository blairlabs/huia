import { safeText, truncate, type NotificationBrand } from "./notification-content";
import type { NotificationMessage } from "@/convex/notifications/notificationMessage";

const ADDRESS_LIMIT = 254;
const SUBJECT_LIMIT = 200;
const BRAND_LIMIT = 256;
const PERSON_LIMIT = 256;

const EMAIL_ADDRESS = /^[^\s@<>]+@[^\s<>@][^\s.<>@]*\.[^\s<>@]+$/u;

export type NotificationEmail = {
  subject: string;
  html: string;
};

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function parseNotificationEmailAddress(value: string): string | null {
  const trimmed = value.trim();

  if (!trimmed || trimmed.length > ADDRESS_LIMIT) return null;

  return EMAIL_ADDRESS.test(trimmed) ? trimmed : null;
}

export function isNotificationEmailAddress(value: string): boolean {
  return parseNotificationEmailAddress(value) !== null;
}

function brandName(brand: NotificationBrand): string {
  return safeText(brand.name, BRAND_LIMIT);
}

function page(title: string, heading: string, content: string[], footer: string): string {
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8" />',
    `<title>${escapeHtml(title)}</title>`,
    "</head>",
    '<body style="margin:0;background:#f4f4f5;font-family:sans-serif;color:#18181b">',
    '<div style="max-width:480px;margin:0 auto;padding:24px">',
    `<h1 style="font-size:20px;line-height:28px;margin:0 0 16px">${escapeHtml(heading)}</h1>`,
    ...content,
    `<p style="color:#71717a;font-size:12px;line-height:20px;margin:24px 0 0">${escapeHtml(footer)}</p>`,
    "</div>",
    "</body>",
    "</html>",
  ].join("");
}

function paragraph(value: string): string {
  return `<p style="font-size:15px;line-height:24px;margin:0 0 12px">${escapeHtml(value)}</p>`;
}

function fieldRow(label: string, value: string): string {
  return `<p style="font-size:15px;line-height:24px;margin:0 0 8px"><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}</p>`;
}

function link(url: string): string {
  const safeUrl = escapeHtml(url);

  return `<p style="margin:24px 0 0"><a href="${safeUrl}" style="display:inline-block;background-color:#18181b;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none">Open dashboard</a></p>`;
}

function notificationFooter(brand: NotificationBrand): string {
  return `You're receiving this because email notifications are on for ${brandName(brand)}.`;
}

function notificationSubject(brand: NotificationBrand, title: string): string {
  return truncate(`${brandName(brand)}: ${title}`, SUBJECT_LIMIT);
}

export function buildNotificationEmail(
  brand: NotificationBrand,
  message: NotificationMessage,
): NotificationEmail {
  const content: string[] = [];

  if (message.person) {
    content.push(paragraph(`${safeText(message.person, PERSON_LIMIT)} ${message.summary}`));
  } else {
    content.push(paragraph(message.summary));
  }

  for (const field of message.fields) {
    content.push(fieldRow(field.label, field.value));
  }

  if (message.url) content.push(link(message.url));

  return {
    subject: notificationSubject(brand, message.title),
    html: page(message.title, message.title, content, notificationFooter(brand)),
  };
}

export function buildNotificationTestEmail(brand: NotificationBrand): NotificationEmail {
  const name = brandName(brand);

  return {
    subject: notificationSubject(brand, "test notification"),
    html: page(
      "Test notification",
      "Test notification",
      [paragraph(`Email is connected to ${name}.`)],
      notificationFooter(brand),
    ),
  };
}

export function buildNotificationVerificationEmail(args: {
  brand: NotificationBrand;
  address: string;
  code: string;
  expiresInMinutes: number;
}): NotificationEmail {
  const name = brandName(args.brand);

  return {
    subject: notificationSubject(args.brand, "Verify your email"),
    html: page(
      "Verify your email",
      "Verify your email",
      [
        paragraph(
          `Enter this code in Lectern to start receiving notifications for ${name} at ${args.address}.`,
        ),
        `<p style="font-size:28px;letter-spacing:6px;font-weight:700;margin:16px 0">${escapeHtml(args.code)}</p>`,
        paragraph(`The code expires in ${args.expiresInMinutes} minutes.`),
      ],
      `You're receiving this because this address was added to notifications for ${name}. If you didn't expect it, ignore this email.`,
    ),
  };
}
