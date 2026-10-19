// Checkout attempt keys, shared by Convex functions and the registration form.
// Keep this module free of server imports so `src/` can bundle it.
//
// A key identifies one paid registration attempt (the checkout `submissionKey`).
// It is not a secret: Stripe's cancel URL carries it back to the register page
// as `?attempt=<key>` so cancelling resumes the same attempt instead of
// starting a new one.

export const CHECKOUT_ATTEMPT_SEARCH_PARAM = "attempt";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isCheckoutAttemptKey(value: string): boolean {
  return UUID_PATTERN.test(value);
}
