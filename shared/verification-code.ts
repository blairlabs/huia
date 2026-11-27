import { z } from "zod";
import { randomToken } from "@/shared/random-token";

export const VERIFICATION_CODE_LENGTH = 6;

const VERIFICATION_CODE_MODULUS = 10 ** VERIFICATION_CODE_LENGTH;

export const VERIFICATION_CODE_TTL_MS = 10 * 60 * 1000;

export const VERIFICATION_CODE_MAX_FAILED_ATTEMPTS = 5;

export const verificationCodeSchema = z
  .string()
  .trim()
  .regex(
    new RegExp(`^\\d{${VERIFICATION_CODE_LENGTH}}$`, "u"),
    `Enter the ${VERIFICATION_CODE_LENGTH}-digit code from the verification email`,
  );

export type VerificationCodeRejection = "no-code" | "expired" | "wrong-code" | "locked-out";

export const VERIFICATION_CODE_REJECTION_MESSAGES: Record<VerificationCodeRejection, string> = {
  "no-code": "That verification code has expired or was already used. Send a new code.",
  expired: "That verification code has expired. Send a new code.",
  "wrong-code": "That verification code is not correct",
  "locked-out": "Too many incorrect tries. Send a new code.",
};

export function newVerificationCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  const value = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);

  return String(value % VERIFICATION_CODE_MODULUS).padStart(VERIFICATION_CODE_LENGTH, "0");
}

export const VERIFICATION_CODE_REQUEST_PATH = "/api/verification-code";

export const VERIFICATION_CODE_REQUEST_MAX_BYTES = 16 * 1024;

export const verificationCodeRequestSchema = z.object({
  eventSlug: z.string(),
  email: z.string(),
  altcha: z.string(),
});

export const verificationCodeSentSchema = z.object({
  email: z.string(),
  verificationRequest: z.string(),
});

export type VerificationCodeSent = z.infer<typeof verificationCodeSentSchema>;

export const verificationCodeRequestRefusedSchema = z.object({ message: z.string() });

export function newVerificationRequest(): string {
  return randomToken(32);
}
