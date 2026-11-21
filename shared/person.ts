import { z } from "zod";
import { isValidEmail } from "@/shared/email";
import { PERSON_NAME_MAX_CHARS } from "@/shared/limits";

export const personNameSchema = z
  .string()
  .trim()
  .min(1, "Name is required")
  .max(PERSON_NAME_MAX_CHARS, `Name must be ${PERSON_NAME_MAX_CHARS} characters or fewer`);

export const personEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .refine(isValidEmail, "A valid email is required");

export const personSchema = z.object({ name: personNameSchema, email: personEmailSchema });
