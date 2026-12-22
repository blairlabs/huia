import { Schema, SchemaTransformation } from "effect";
import { USER_NAME_MAX_CHARS } from "@/shared/limits";

/** Trims the user's profile name before checking that it is non-empty and within the profile length limit. */
export const userNameSchema = Schema.String.pipe(Schema.decode(SchemaTransformation.trim())).check(
  Schema.isMinLength(1, { message: "Name is required" }),
  Schema.isMaxLength(USER_NAME_MAX_CHARS, {
    message: `Name must be ${USER_NAME_MAX_CHARS} characters or fewer`,
  }),
);

/** Accepts the signed-in user's new display name, which takes precedence over the sign-in provider's name. */
export const updateProfileArgs = Schema.Struct({ name: userNameSchema });
