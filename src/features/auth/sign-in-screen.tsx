import { useState } from "react";
import { Navigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { useConvexAuth } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Brand } from "@/components/brand";
import { BaseSubmitButton } from "@/components/forms/submit-button";
import { Container, Stack } from "@/components/layout";
import { PageLoading } from "@/components/page-loading";
import { Text } from "@/components/text";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { authClient } from "@/lib/auth-client";
import { reportUnexpectedError } from "@/lib/error-tracking";
import { OIDC_PROVIDER_ID } from "@/shared/auth";

const SIGN_IN_ERRORS = new Map([
  ["INVALID_EMAIL_OR_PASSWORD", "That email and password don't match an account."],
  [
    "account_not_linked",
    "Your single sign-on account has no verified email, so it can't sign in to an existing account.",
  ],
]);

function signInErrorMessage(code: string | undefined, status: number | undefined): string {
  if (status === 429) return "Too many attempts. Wait a minute, then try again.";

  return (code ? SIGN_IN_ERRORS.get(code) : undefined) ?? "Could not sign you in. Try again.";
}

/**
 * Sign-in screen offering configured OIDC alongside email and password; when continuing an AI
 * assistant authorization it stays on screen after sign-in instead of redirecting to the dashboard.
 */
export function SignInScreen({
  redirectError,
  continuesAuthorization,
}: {
  redirectError: string | undefined;
  continuesAuthorization: boolean;
}) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const [signedInHere, setSignedInHere] = useState(false);
  const { data: options } = useQuery(convexQuery(api.auth.signInOptions, {}));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);

  const [error, setError] = useState<string | null>(
    redirectError ? signInErrorMessage(redirectError, undefined) : null,
  );

  if (isLoading || options === undefined) return <PageLoading label="Loading sign-in" />;

  if (continuesAuthorization && signedInHere) {
    return <PageLoading label="Continuing to the AI assistant" />;
  }

  if (isAuthenticated && !continuesAuthorization) return <Navigate to="/dashboard" />;

  async function signInWithPassword() {
    setPending(true);
    setError(null);

    try {
      const result = await authClient.signIn.email({ email, password });

      if (!result.error) {
        setSignedInHere(true);

        return;
      }

      setError(signInErrorMessage(result.error.code, result.error.status));
    } catch (cause) {
      reportUnexpectedError(cause);
      setError(signInErrorMessage(undefined, undefined));
    }

    setPending(false);
  }

  async function signInWithOidc() {
    setError(null);

    try {
      const result = await authClient.signIn.social({
        provider: OIDC_PROVIDER_ID,
        callbackURL: "/dashboard",
        errorCallbackURL: "/login",
      });

      if (result.error) setError(signInErrorMessage(result.error.code, result.error.status));
    } catch (cause) {
      reportUnexpectedError(cause);
      setError(signInErrorMessage(undefined, undefined));
    }
  }

  return (
    <Container size="sm">
      <Stack gap={6}>
        <Brand to="/" className="justify-center" />
        <Stack gap={1} className="text-center">
          <Text variant="title">Sign in</Text>
          <Text variant="muted">
            {continuesAuthorization
              ? "Sign in to connect an AI assistant."
              : "Sign in to manage your organisation's events."}
          </Text>
        </Stack>
        {error ? (
          <Alert variant="error">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        {options?.oidc ? (
          <>
            <Button size="lg" onClick={() => void signInWithOidc()}>
              Continue with {options.oidc.name}
            </Button>
            <Separator />
          </>
        ) : null}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void signInWithPassword();
          }}
        >
          <Stack gap={4}>
            <Field>
              <FieldLabel htmlFor="email">Email</FieldLabel>
              <Input
                id="email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="password">Password</FieldLabel>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            <BaseSubmitButton
              size="lg"
              variant={options?.oidc ? "outline" : "default"}
              pending={pending}
              pendingLabel="Signing in…"
            >
              Sign in with password
            </BaseSubmitButton>
          </Stack>
        </form>
      </Stack>
    </Container>
  );
}
