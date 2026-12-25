import type { EmailId } from "@convex-dev/resend";

/** Brands a string as a Resend component `EmailId` for tests that seed or receive the component's wire shape. */
export function emailId(value: string): EmailId {
  // SAFETY: Resend's EmailId is a branded string; the test only needs the component's wire shape.
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- Resend's EmailId is a branded string; see above.
  return value as EmailId;
}
