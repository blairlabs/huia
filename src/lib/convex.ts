import { ConvexReactClient } from "convex/react";
import { Result } from "effect";
import { flushSync } from "react-dom";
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
 * through here, so when one arrives for somebody else Convex gets none, which signs the page out.
 * Once what only the first person may see has left the screen, the page reloads as the next one's.
 * If that reload never happens, the page still works signed out. A new session of the same person
 * changes nothing.
 */
class OnePersonConvexClient extends ConvexReactClient {
  private userId: string | undefined;
  private isSomebodyElse = false;
  private tokenRequests = 0;

  override setAuth(
    ...[fetchToken, onChange, onRefreshChange]: Parameters<ConvexReactClient["setAuth"]>
  ) {
    super.setAuth(
      async (options) => {
        this.tokenRequests += 1;
        const request = this.tokenRequests;
        const token = await fetchToken(options);
        const userId = token ? tokenUserId(token) : undefined;
        const isOutdated = request !== this.tokenRequests;

        if (userId === undefined || isOutdated) return token;

        this.userId ??= userId;
        this.isSomebodyElse = userId !== this.userId;

        return this.isSomebodyElse ? null : token;
      },
      (isAuthenticated) => {
        flushSync(() => onChange?.(isAuthenticated));

        if (this.isSomebodyElse) window.location.reload();
      },
      onRefreshChange,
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
