const ADDRESS_LIMIT = 254;

const EMAIL_ADDRESS = /^[^\s@<>]+@[^\s<>@][^\s.<>@]*\.[^\s<>@]+$/u;

export function parseNotificationEmailAddress(value: string): string | null {
  const trimmed = value.trim();

  if (!trimmed || trimmed.length > ADDRESS_LIMIT) return null;

  return EMAIL_ADDRESS.test(trimmed) ? trimmed : null;
}

export function isNotificationEmailAddress(value: string): boolean {
  return parseNotificationEmailAddress(value) !== null;
}
