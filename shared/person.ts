import { z } from "zod";
import { isValidEmail } from "@/shared/email";
import { PERSON_NAME_MAX_CHARS } from "@/shared/limits";

/** Trims a Participant or Waitlist Entry name before enforcing the non-empty and length requirements. */
export const personNameSchema = z
  .string()
  .trim()
  .min(1, "Name is required")
  .max(PERSON_NAME_MAX_CHARS, `Name must be ${PERSON_NAME_MAX_CHARS} characters or fewer`);

/** Trims and lowercases email input before checking whether it is a valid address. */
export const personEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .refine(isValidEmail, "A valid email is required");

/** Requires both a trimmed name and a normalised email for Participant and Waitlist Entry records. */
export const personSchema = z.object({ name: personNameSchema, email: personEmailSchema });
