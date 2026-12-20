import { Result } from "effect";
import { z } from "zod";
import { parseJson } from "@/shared/json";

/** The person and Connected app an OAuth grant record belongs to. */
export type OAuthGrantOwner = { userId: string; clientId: string };

const authorizationCodeValue = z.object({
  type: z.literal("authorization_code"),
  userId: z.string(),
  query: z.object({ client_id: z.string() }),
});

/** Read the owner of a pending authorization code from a Better Auth `verification` row value, or `null` when the row holds anything else. */
export function authorizationCodeOwner(value: string): OAuthGrantOwner | null {
  const raw = parseJson(value);

  if (Result.isFailure(raw)) return null;

  const parsed = authorizationCodeValue.safeParse(raw.success);

  return parsed.success
    ? { userId: parsed.data.userId, clientId: parsed.data.query.client_id }
    : null;
}
