import { useState } from "react";
import { Navigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { useConvexAuth } from "convex/react";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { Brand } from "@/components/brand";
import { Container, Row, Stack } from "@/components/layout";
import { PageLoading } from "@/components/page-loading";
import { Text } from "@/components/text";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { ConsentRequest } from "@/features/auth/consent-request";
import { authClient } from "@/lib/auth-client";
import type { McpScope } from "@/shared/mcp";
import { membershipRoleLabel } from "@/shared/permissions";

const SCOPE_DESCRIPTIONS: Record<McpScope, { label: string; detail: string }> = {
  read: {
    label: "Read",
    detail: "See events, registrations, the waitlist, campaigns and settings.",
  },
  manage: {
    label: "Manage",
    detail:
      "Everything Read allows, and make changes, such as editing events, importing registrations and checking people in.",
  },
};

const consentError = z.object({
  error_description: z.string().optional(),
  message: z.string().optional(),
});

const NO_ACCESS =
  "You don't have access to this organisation, so you can't connect an AI assistant.";

function consentErrorMessage(error: z.infer<typeof consentError> | undefined): string {
  return error?.error_description ?? error?.message ?? "Could not record your answer. Try again.";
}

export function ConsentScreen({ request }: { request: ConsentRequest | null }) {
  const { isLoading, isAuthenticated } = useConvexAuth();

  if (isLoading) return <PageLoading label="Loading" />;

  if (!isAuthenticated) return <Navigate to="/login" search replace />;

  if (!request) {
    return (
      <ConsentFrame>
        <Alert variant="error">
          <AlertDescription>
            This link to connect an AI assistant is incomplete. Start connecting again from the
            assistant.
          </AlertDescription>
        </Alert>
      </ConsentFrame>
    );
  }

  return <ConsentPrompt request={request} />;
}

function ConsentFrame({ children }: { children: React.ReactNode }) {
  return (
    <Container size="sm">
      <Stack gap={6}>
        <Brand to="/" className="justify-center" />
        {children}
      </Stack>
    </Container>
  );
}

function ConsentPrompt({ request }: { request: ConsentRequest }) {
  const { data: client } = useQuery(
    convexQuery(api.oauthGrants.consentClient, { clientId: request.clientId }),
  );

  const { data: access } = useQuery(convexQuery(api.memberships.current, {}));
  const [pending, setPending] = useState<"allow" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (client === undefined || access === undefined) {
    return <PageLoading label="Loading the AI assistant" />;
  }

  if (client === null) {
    return (
      <ConsentFrame>
        <Alert variant="error">
          <AlertDescription>
            Huia doesn't recognise this AI assistant. Start connecting again from the assistant.
          </AlertDescription>
        </Alert>
      </ConsentFrame>
    );
  }

  const isMember = access.kind === "member";

  async function answer(accept: boolean) {
    setPending(accept ? "allow" : "deny");
    setError(null);

    const result = await authClient.$fetch("/oauth2/consent", {
      method: "POST",
      body: { accept },
    });

    if (result.error) {
      setError(consentErrorMessage(consentError.safeParse(result.error).data));
      setPending(null);
    }
  }

  return (
    <ConsentFrame>
      <Stack gap={2} className="text-center">
        <Text variant="title">Connect {client.name}?</Text>
        <Text variant="muted">
          {client.name} wants to act as you in this organisation. It can do only what you allow
          below, and only what your role lets you do.
        </Text>
      </Stack>

      <Card className="divide-y">
        <Stack gap={1} className="px-4 py-3.5">
          <Row gap={2} className="flex-wrap">
            <span className="font-medium">{client.name}</span>
            {client.verifiedHost ? (
              <Badge variant="secondary">{client.verifiedHost}</Badge>
            ) : (
              <Badge variant="warning">Unverified</Badge>
            )}
          </Row>
          <Text variant="caption">
            {client.verifiedHost
              ? `Its details come from ${client.verifiedHost}.`
              : "Huia can't confirm who made this app. Allow it only if you started connecting it yourself."}
          </Text>
          {request.redirectHost ? (
            <Text variant="caption">
              After you answer, you'll return to {request.redirectHost}.
            </Text>
          ) : null}
        </Stack>

        <Stack gap={3} className="px-4 py-3.5">
          <span className="font-medium">It asks to</span>
          {request.scopes.map((scope) => (
            <Stack key={scope} gap={0}>
              <span className="text-sm font-medium">{SCOPE_DESCRIPTIONS[scope].label}</span>
              <Text variant="caption">{SCOPE_DESCRIPTIONS[scope].detail}</Text>
            </Stack>
          ))}
        </Stack>

        <Stack gap={0} className="px-4 py-3.5">
          <span className="font-medium">Your role</span>
          <Text variant="caption">
            {isMember
              ? `${membershipRoleLabel(access.role)}. ${client.name} can't do anything your role can't.`
              : "None"}
          </Text>
        </Stack>
      </Card>

      {isMember ? null : (
        <Alert variant="error">
          <AlertDescription>{NO_ACCESS}</AlertDescription>
        </Alert>
      )}

      {error ? (
        <Alert variant="error">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <Row gap={2} className="justify-end">
        <Button variant="outline" disabled={pending !== null} onClick={() => void answer(false)}>
          {pending === "deny" ? "Denying…" : "Deny"}
        </Button>
        <Button disabled={pending !== null || !isMember} onClick={() => void answer(true)}>
          {pending === "allow" ? "Allowing…" : "Allow"}
        </Button>
      </Row>

      <Text variant="caption" className="text-center">
        You can revoke it any time under Connected apps on your account.
      </Text>
    </ConsentFrame>
  );
}
