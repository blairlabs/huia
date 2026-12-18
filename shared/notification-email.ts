const ADDRESS_LIMIT = 254;

const EMAIL_ADDRESS = /^[^\s@<>]+@[^\s<>@][^\s.<>@]*\.[^\s<>@]+$/u;

/** Trims input and returns it if it passes the basic address pattern and length checks; it does not verify the address. */
export function parseNotificationEmailAddress(value: string): string | null {
  const trimmed = value.trim();

  if (!trimmed || trimmed.length > ADDRESS_LIMIT) return null;

  return EMAIL_ADDRESS.test(trimmed) ? trimmed : null;
}
