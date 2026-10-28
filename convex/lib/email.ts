// RFC 5321 caps an address at 254 characters.
const EMAIL_MAX_LENGTH = 254;

// Local part, then a domain of dot-separated labels with at least one dot.
const EMAIL_PATTERN = /^[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+$/;

export function isValidEmail(email: string): boolean {
  return email.length <= EMAIL_MAX_LENGTH && EMAIL_PATTERN.test(email);
}
