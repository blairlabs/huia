// Checkout attempt keys, shared by Convex functions and the registration form.
// Keep this module free of server imports so `src/` can bundle it.
//
// A key is a random UUID identifying one paid registration attempt (the
// checkout `submissionKey`). The form keeps it in the tab's sessionStorage.

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isCheckoutAttemptKey(value: string): boolean {
  return UUID_PATTERN.test(value);
}
