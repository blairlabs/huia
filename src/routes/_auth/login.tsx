import { convexQuery } from "@convex-dev/react-query";
import { createFileRoute, useLocation } from "@tanstack/react-router";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { continuesAuthorization } from "@/features/auth/consent-request";
import { SignInScreen } from "@/features/auth/sign-in-screen";

const searchSchema = z.looseObject({ error: z.string().optional() });

/** Sign-in route preloading auth provider options and handling redirect errors and OAuth continuation. */
export const Route = createFileRoute("/_auth/login")({
  validateSearch: searchSchema,
  loader: async ({ context }) => {
    await context.queryClient.query({
      ...convexQuery(api.auth.signInOptions, {}),
      staleTime: "static",
    });
  },
  component: Login,
});

function Login() {
  const { error } = Route.useSearch();
  const searchStr = useLocation({ select: (location) => location.searchStr });

  return (
    <SignInScreen
      redirectError={error}
      continuesAuthorization={continuesAuthorization(searchStr)}
    />
  );
}
