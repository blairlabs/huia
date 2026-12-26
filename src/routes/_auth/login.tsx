import { convexQuery } from "@convex-dev/react-query";
import { createFileRoute, useLocation } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { continuesAuthorization } from "@/features/auth/consent-request";
import { SignInScreen } from "@/features/auth/sign-in-screen";

const searchSchema = z.looseObject({ error: z.string().optional() });

/**
 * Reads whether the page request carries a session cookie, so the server can render the form for a
 * visitor who has no session. In the browser it reads nothing, and the screen waits for auth state.
 */
const readHasSessionCookie = createIsomorphicFn()
  .server(async () => {
    const [{ getRequestHeaders }, { getSessionCookie }] = await Promise.all([
      import("@tanstack/react-start/server"),
      import("better-auth/cookies"),
    ]);

    return getSessionCookie(getRequestHeaders()) !== null;
  })
  .client(() => undefined);

/** Sign-in route preloading auth provider options and handling redirect errors and OAuth continuation. */
export const Route = createFileRoute("/_auth/login")({
  validateSearch: searchSchema,
  beforeLoad: async () => ({ hasSessionCookie: await readHasSessionCookie() }),
  loader: async ({ context }) => {
    await context.queryClient.query({
      ...convexQuery(api.auth.signInOptions, {}),
      staleTime: "static",
    });
  },
  headers: () => ({ "Cache-Control": "private, no-cache" }),
  component: Login,
});

function Login() {
  const { error } = Route.useSearch();
  const searchStr = useLocation({ select: (location) => location.searchStr });
  const hasSessionCookie = Route.useRouteContext({ select: (context) => context.hasSessionCookie });

  return (
    <SignInScreen
      redirectError={error}
      signedOut={hasSessionCookie === false}
      continuesAuthorization={continuesAuthorization(searchStr)}
    />
  );
}
