import { Redacted, Result } from "effect";
import { z } from "zod";
import { parseJson } from "@/shared/json";

/**
 * Convex token of a dashboard page's session: `pending` while the server render fetches it, then
 * `value` in the browser once the streamed token arrived before hydration.
 */
export type PageConvexToken = {
  pending?: Promise<Redacted.Redacted | undefined>;
  value?: Redacted.Redacted;
};

/**
 * Longest hydration waits for a dashboard page's streamed Convex token. The server gives up on the
 * token after two seconds and streams `undefined`, so this only matters when the stream breaks.
 */
const TOKEN_STREAM_WAIT_MS = 2000;

/**
 * Waits for the Convex token streamed with a dashboard page. Waiting is worth it: the token is at
 * most one server request away, and without it the browser starts a session request and a token
 * request of its own.
 *
 * @returns The token, or `undefined` when the page streamed none, the stream failed, or it brought
 * nothing within two seconds. The browser then fetches the token itself, so a failure is not reported.
 */
export async function receivePageConvexToken(
  streamed: Promise<string | undefined>,
): Promise<Redacted.Redacted | undefined> {
  const token = await Promise.race([
    streamed.catch(() => undefined),
    new Promise<undefined>((resolve) => {
      setTimeout(resolve, TOKEN_STREAM_WAIT_MS);
    }),
  ]);

  return token === undefined ? undefined : Redacted.make(token);
}

const tokenClaims = z.object({ sessionId: z.string() });

/** Reads the Better Auth session a Convex token was made for, without checking its signature, or `undefined` when it names none. */
export function convexTokenSessionId(token: Redacted.Redacted): string | undefined {
  const [, payload = ""] = Redacted.value(token).split(".");

  const sessionId = Result.try(() => atob(payload.replaceAll("-", "+").replaceAll("_", "/"))).pipe(
    Result.flatMap(parseJson),
    Result.map((claims) => tokenClaims.safeParse(claims).data?.sessionId),
  );

  return Result.getOrUndefined(sessionId);
}
