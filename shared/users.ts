import { z } from "zod";
import { USER_NAME_MAX_CHARS } from "@/shared/limits";

export const userNameSchema = z
  .string()
  .trim()
  .min(1, "Name is required")
  .max(USER_NAME_MAX_CHARS, `Name must be ${USER_NAME_MAX_CHARS} characters or fewer`);

export const updateProfileArgs = z.object({ name: userNameSchema });
