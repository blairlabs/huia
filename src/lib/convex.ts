import { ConvexReactClient } from "convex/react";
import { Result } from "effect";
import { z } from "zod";
import { env } from "@/lib/env";
import { parseJson } from "@/shared/json";

const tokenClaims = z.object({ sub: z.string() });

/** The user a Convex token signs in, or `undefined` for a token that names none, which Convex refuses. */
function tokenUserId(token: string): string | undefined {
  const payload = (token.split(".")[1] ?? "").replaceAll("-", "+").replaceAll("_", "/");

  const claims = Result.getOrNull(
    Result.flatMap(
      Result.try(() => atob(payload)),
      parseJson,
    ),
  );

  return tokenClaims.safeParse(claims).data?.sub;
}

/**
 * Convex client of a page that belongs to one person: the first who signs in. Every token passes
 * through here, so when one arrives for somebody else the page reloads as theirs, and nothing it
 * held for the first person is left. Convex gets no answer meanwhile, so it signs in nobody while
 * the page is going. A new session of the same person changes nothing.
 */
class OnePersonConvexClient extends ConvexReactClient {
  private userId: string | undefined;

  override setAuth(...[fetchToken, ...listeners]: Parameters<ConvexReactClient["setAuth"]>) {
    super.setAuth(
      async (options) => {
        const token = await fetchToken(options);
        const userId = token ? tokenUserId(token) : undefined;

        if (userId === undefined) return token;

        this.userId ??= userId;

        if (userId === this.userId) return token;

        window.location.reload();

        return await new Promise<never>(() => {});
      },
      ...listeners,
    );
  }
}

/**
 * Shared Convex client connected to `VITE_CONVEX_URL`. It keeps the first Convex token it
 * authenticates with until shortly before that token expires, rather than fetching a second one as
 * soon as Convex accepts the first.
 */
export const convex = new OnePersonConvexClient(env.VITE_CONVEX_URL, {
  initialAuthTokenReuse: true,
});
