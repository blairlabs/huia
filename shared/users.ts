import { z } from "zod";
import { USER_NAME_MAX_CHARS } from "@/shared/limits";

/** Trims the user's profile name before checking that it is non-empty and within the profile length limit. */
export const userNameSchema = z
  .string()
  .trim()
  .min(1, "Name is required")
  .max(USER_NAME_MAX_CHARS, `Name must be ${USER_NAME_MAX_CHARS} characters or fewer`);

/** Accepts the signed-in user's new display name, which takes precedence over the sign-in provider's name. */
export const updateProfileArgs = z.object({ name: userNameSchema });
