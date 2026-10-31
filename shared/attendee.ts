import { z } from "zod";
import { isValidEmail } from "./email";

export const attendeeNameSchema = z.string().trim().min(1, "Name is required");

export const attendeeEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .refine(isValidEmail, "A valid email is required");

export const attendeeSchema = z.object({ name: attendeeNameSchema, email: attendeeEmailSchema });
