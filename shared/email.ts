import { EMAIL_MAX_CHARS } from "@/shared/limits";

const EMAIL_PATTERN = /^[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+$/;

/** Checks length and basic address syntax, requiring a dotted domain without trimming the input. */
export function isValidEmail(email: string): boolean {
  return email.length <= EMAIL_MAX_CHARS && EMAIL_PATTERN.test(email);
}
