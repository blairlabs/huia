import type { Infer } from "convex/values";
import type { notificationBrandValidator } from "@/convex/notifications/targets";
import { HEX_COLOR } from "@/shared/color";

const DEFAULT_ACCENT_COLOR = 0x5865f2;

export type NotificationBrand = Infer<typeof notificationBrandValidator>;

export function truncate(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;

  return `${value.slice(0, maxLength - 1)}…`;
}

export function clean(value: string): string {
  let cleaned = "";

  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    cleaned += code < 32 || code === 127 ? " " : character;
  }

  return cleaned.trim();
}

export function safeText(value: string, maxLength: number): string {
  return truncate(clean(value), maxLength);
}

export function accentColorToInt(accent?: string | null): number {
  if (!accent || !HEX_COLOR.test(accent)) return DEFAULT_ACCENT_COLOR;

  return Number.parseInt(accent.slice(1), 16);
}
