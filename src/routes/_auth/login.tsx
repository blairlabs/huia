import { convexQuery } from "@convex-dev/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { SignInScreen } from "@/features/auth/sign-in-screen";

const searchSchema = z.object({ error: z.string().optional() });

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

  return <SignInScreen redirectError={error} />;
}
