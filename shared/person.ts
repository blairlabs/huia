import { z } from "zod";
import { isValidEmail } from "@/shared/email";

export const personNameSchema = z.string().trim().min(1, "Name is required");

export const personEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .refine(isValidEmail, "A valid email is required");

export const personSchema = z.object({ name: personNameSchema, email: personEmailSchema });
