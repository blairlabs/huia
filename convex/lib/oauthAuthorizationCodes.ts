import { Result } from "effect";
import { z } from "zod";
import { parseJson } from "@/shared/json";

/** The person and Connected app an OAuth grant record belongs to. */
export type OAuthGrantOwner = {
  /** Better Auth user ID, which is the person's identity `subject`, not a Huia `users` ID. */
  userId: string;
  /** OAuth client ID of the Connected app. */
  clientId: string;
};

const authorizationCodeValue = z.object({
  type: z.literal("authorization_code"),
  userId: z.string(),
  query: z.object({ client_id: z.string() }),
});

/**
 * Reads the owner of a pending authorization code from a Better Auth `verification` row value.
 *
 * @returns The code's owner, or `null` when the row holds another kind of verification value, which is not a failure.
 */
export function authorizationCodeOwner(value: string): OAuthGrantOwner | null {
  const raw = parseJson(value);

  if (Result.isFailure(raw)) return null;

  const parsed = authorizationCodeValue.safeParse(raw.success);

  return parsed.success
    ? { userId: parsed.data.userId, clientId: parsed.data.query.client_id }
    : null;
}
