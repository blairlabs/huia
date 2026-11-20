import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { SignInScreen } from "@/features/auth/sign-in-screen";

const searchSchema = z.object({ error: z.string().optional() });

export const Route = createFileRoute("/_auth/login")({
  validateSearch: searchSchema,
  component: Login,
});

function Login() {
  const { error } = Route.useSearch();

  return <SignInScreen redirectError={error} />;
}
