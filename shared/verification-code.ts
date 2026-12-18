import { z } from "zod";
import { randomToken } from "@/shared/random-token";

/** Number of decimal digits in an emailed Verification code, including leading zeroes. */
export const VERIFICATION_CODE_LENGTH = 6;

const VERIFICATION_CODE_MODULUS = 10 ** VERIFICATION_CODE_LENGTH;

/** Verification code lifetime in milliseconds measured from issuance. */
export const VERIFICATION_CODE_TTL_MS = 10 * 60 * 1000;

/** Attempt budget per issued code, shared by wrong guesses, Allowlist denials and rejected Discount Codes. */
export const VERIFICATION_CODE_MAX_FAILED_ATTEMPTS = 5;

/** Trims pasted input and checks its digit format without dropping leading zeroes or verifying the code. */
export const verificationCodeSchema = z
  .string()
  .trim()
  .regex(
    new RegExp(`^\\d{${VERIFICATION_CODE_LENGTH}}$`, "u"),
    `Enter the ${VERIFICATION_CODE_LENGTH}-digit code from the verification email`,
  );

/** Reasons for rejecting an attempt, with `no-code` covering missing requests and Event or email mismatches. */
export type VerificationCodeRejection = "no-code" | "expired" | "wrong-code" | "locked-out";

/** Public copy for rejected attempts, prompting a new code when the current one can no longer be used. */
export const VERIFICATION_CODE_REJECTION_MESSAGES: Record<VerificationCodeRejection, string> = {
  "no-code": "That verification code has expired or was already used. Send a new code.",
  expired: "That verification code has expired. Send a new code.",
  "wrong-code": "That verification code is not correct",
  "locked-out": "Too many incorrect tries. Send a new code.",
};

/** Generates a random decimal code as a fixed-width string, padding it with leading zeroes when needed. */
export function newVerificationCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  const value = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);

  return String(value % VERIFICATION_CODE_MODULUS).padStart(VERIFICATION_CODE_LENGTH, "0");
}

/** App-relative POST route for requesting a Verification code on a Public page. */
export const VERIFICATION_CODE_REQUEST_PATH = "/api/verification-code";

/** Request body limit in bytes enforced by the app before forwarding a code request. */
export const VERIFICATION_CODE_REQUEST_MAX_BYTES = 16 * 1024;

/** Validates the request payload shape without validating the email, Event eligibility or ALTCHA proof. */
export const verificationCodeRequestSchema = z.object({
  eventSlug: z.string(),
  email: z.string(),
  altcha: z.string(),
});

/** Validates the browser receipt for a code request without requiring the emailed code. */
export const verificationCodeSentSchema = z.object({
  email: z.string(),
  verificationRequest: z.string(),
});

/** Request receipt whose normalised email and opaque token are submitted with the emailed Verification code. */
export type VerificationCodeSent = z.infer<typeof verificationCodeSentSchema>;

/** Validates the readable refusal returned when asking for a code, not when submitting one. */
export const verificationCodeRequestRefusedSchema = z.object({ message: z.string() });

/** Generates the opaque token returned to the browser to identify a particular code issuance. */
export function newVerificationRequest(): string {
  return randomToken(32);
}
