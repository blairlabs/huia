import { useState } from "react";
import { Navigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { useConvexAuth } from "convex/react";
import { ArrowLeftRightIcon, CalendarIcon, CheckIcon, ShieldCheckIcon } from "lucide-react";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { Brand } from "@/components/brand";
import { IconText } from "@/components/icon-text";
import { Container, Row, Stack } from "@/components/layout";
import { PageLoading } from "@/components/page-loading";
import { Text } from "@/components/text";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardPanel } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import type { ConsentRequest } from "@/features/auth/consent-request";
import { authClient } from "@/lib/auth-client";
import { currentUserQuery } from "@/lib/convex-queries";
import type { McpScope } from "@/shared/mcp";
import { membershipRoleLabel } from "@/shared/permissions";

const SCOPE_DESCRIPTIONS: Record<McpScope, { label: string; detail: string }> = {
  read: {
    label: "Read",
    detail: "see events, registrations, waitlist, campaigns and settings",
  },
  manage: {
    label: "Manage",
    detail: "edit events, import registrations and check people in",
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

function effectiveScopes(scopes: readonly McpScope[]): readonly McpScope[] {
  if (scopes.includes("manage")) return ["read", "manage"];

  if (scopes.includes("read")) return ["read"];

  return [];
}

function appMonogram(name: string): string {
  const first = name.trim().charAt(0).toUpperCase();

  return first || "?";
}

function resolveTargetName(orgName: string | undefined): string {
  const trimmed = orgName?.trim();

  return trimmed && trimmed !== "Organisation" ? trimmed : "Huia";
}

function signedInSummary(
  user: { name?: string; email?: string } | null,
  roleLabel: string,
): string {
  const identity = user?.name?.trim() || user?.email || null;

  return identity ? `Signed in as ${identity} · ${roleLabel}` : `Role · ${roleLabel}`;
}

function ConsentMarks({ appName, orgIconUrl }: { appName: string; orgIconUrl: string | null }) {
  return (
    <Row gap={3} aria-hidden="true" className="justify-center">
      <span className="flex size-11 items-center justify-center rounded-xl border bg-muted/60 text-base font-semibold tracking-tight text-foreground shadow-xs/5">
        {appMonogram(appName)}
      </span>
      <Row gap={1} className="text-muted-foreground">
        <span className="h-px w-5 border-t border-dashed border-muted-foreground/32" />
        <span className="flex size-6 items-center justify-center rounded-full border bg-background">
          <ArrowLeftRightIcon className="size-3" />
        </span>
        <span className="h-px w-5 border-t border-dashed border-muted-foreground/32" />
      </Row>
      {orgIconUrl ? (
        <img
          src={orgIconUrl}
          alt=""
          className="size-11 rounded-xl border bg-background object-cover shadow-xs/5"
        />
      ) : (
        <span className="flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs/5">
          <CalendarIcon className="size-5" />
        </span>
      )}
    </Row>
  );
}

function ConsentHeader({
  appName,
  targetName,
  orgIconUrl,
  summary,
}: {
  appName: string;
  targetName: string;
  orgIconUrl: string | null;
  summary: string;
}) {
  return (
    <Stack gap={4} className="items-center text-center wrap-anywhere">
      <ConsentMarks appName={appName} orgIconUrl={orgIconUrl} />
      <Stack gap={1} className="w-full">
        <Text variant="heading" as="h1" className="font-normal text-balance">
          <span className="font-semibold">{appName}</span> wants to access {targetName}
        </Text>
        <Text variant="muted" className="text-balance">
          {summary}
        </Text>
      </Stack>
    </Stack>
  );
}

export function ConsentScreen({ request }: { request: ConsentRequest | null }) {
  const { isLoading, isAuthenticated } = useConvexAuth();

  if (isLoading) return <PageLoading label="Loading" />;

  if (!isAuthenticated) return <Navigate to="/login" search replace />;

  if (!request) {
    return (
      <ConsentFrame showBrand>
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

function ConsentFrame({
  children,
  showBrand = false,
}: {
  children: React.ReactNode;
  showBrand?: boolean;
}) {
  return (
    <Container size="md" className="px-4 py-8 sm:p-6">
      <Stack gap={4}>
        {showBrand ? <Brand to="/" className="justify-center" /> : null}
        {children}
      </Stack>
    </Container>
  );
}

function ConsentPermissions({
  scopes,
  appName,
  isMember,
}: {
  scopes: readonly McpScope[];
  appName: string;
  isMember: boolean;
}) {
  if (scopes.length === 0 && !isMember) return null;

  return (
    <Stack gap={3} className="rounded-xl bg-muted/60 px-4 py-3.5 text-sm wrap-anywhere">
      {scopes.length > 0 ? (
        <ul className="flex flex-col gap-2.5">
          {scopes.map((scope) => (
            <li key={scope}>
              <IconText
                icon={<CheckIcon aria-hidden="true" className="text-muted-foreground" />}
                className="gap-2.5"
              >
                <span className="font-medium text-foreground">
                  {SCOPE_DESCRIPTIONS[scope].label}
                </span>
                <span className="text-muted-foreground"> — {SCOPE_DESCRIPTIONS[scope].detail}</span>
              </IconText>
            </li>
          ))}
        </ul>
      ) : null}
      {scopes.length > 0 && isMember ? <Separator /> : null}
      {isMember ? (
        <IconText
          icon={<ShieldCheckIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />}
          className="gap-2.5 text-xs text-muted-foreground"
        >
          {appName} can&apos;t do more than your role allows.
        </IconText>
      ) : null}
    </Stack>
  );
}

function ConsentTrustFootnote({
  appName,
  verifiedHost,
  redirectHost,
}: {
  appName: string;
  verifiedHost: string | null;
  redirectHost: string | null;
}) {
  return (
    <Stack gap={2} className="items-center text-center wrap-anywhere">
      <Row gap={2} className="flex-wrap justify-center">
        {verifiedHost ? (
          <Badge variant="secondary">{verifiedHost}</Badge>
        ) : (
          <Badge variant="warning">Unverified</Badge>
        )}
        {redirectHost ? (
          <Text variant="caption" as="span">
            Redirects to <span className="font-medium text-foreground">{redirectHost}</span>
          </Text>
        ) : null}
      </Row>
      <Text variant="caption" className="text-balance">
        {verifiedHost
          ? `Its details come from ${verifiedHost}.`
          : `Huia can't confirm who made ${appName}. Allow only if you started connecting it.`}
      </Text>
    </Stack>
  );
}

function ConsentActions({
  isMember,
  pending,
  onAnswer,
}: {
  isMember: boolean;
  pending: "allow" | "deny" | null;
  onAnswer: (accept: boolean) => void;
}) {
  const disabled = pending !== null;

  return (
    <div className="grid grid-cols-2 gap-3">
      <Button
        size="lg"
        variant="outline"
        className="w-full"
        disabled={disabled}
        onClick={() => onAnswer(false)}
      >
        {pending === "deny" ? "Denying…" : "Deny"}
      </Button>
      <Button
        size="lg"
        className="w-full"
        disabled={disabled || !isMember}
        onClick={() => onAnswer(true)}
      >
        {pending === "allow" ? "Allowing…" : "Allow"}
      </Button>
    </div>
  );
}

function ConsentPrompt({ request }: { request: ConsentRequest }) {
  const { data: client } = useQuery(
    convexQuery(api.oauthGrants.consentClient, { clientId: request.clientId }),
  );

  const { data: access } = useQuery(convexQuery(api.memberships.current, {}));
  const { data: publicPage } = useQuery(convexQuery(api.organizations.getPublicPage, {}));
  const { data: user } = useQuery(currentUserQuery());
  const [pending, setPending] = useState<"allow" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (
    client === undefined ||
    access === undefined ||
    publicPage === undefined ||
    user === undefined
  ) {
    return <PageLoading label="Loading the AI assistant" />;
  }

  if (client === null) {
    return (
      <ConsentFrame showBrand>
        <Alert variant="error">
          <AlertDescription>
            Huia doesn&apos;t recognise this AI assistant. Start connecting again from the
            assistant.
          </AlertDescription>
        </Alert>
      </ConsentFrame>
    );
  }

  const isMember = access.kind === "member";
  const roleLabel = isMember ? membershipRoleLabel(access.role) : "No access";
  const targetName = resolveTargetName(publicPage?.org.name);
  const summary = signedInSummary(user, roleLabel);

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
      <Card>
        <CardPanel className="flex flex-col gap-6 sm:p-7">
          <ConsentHeader
            appName={client.name}
            targetName={targetName}
            orgIconUrl={publicPage?.org.iconUrl ?? null}
            summary={summary}
          />

          <ConsentPermissions
            scopes={effectiveScopes(request.scopes)}
            appName={client.name}
            isMember={isMember}
          />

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

          <Stack gap={4}>
            <ConsentActions
              isMember={isMember}
              pending={pending}
              onAnswer={(accept) => void answer(accept)}
            />

            <ConsentTrustFootnote
              appName={client.name}
              verifiedHost={client.verifiedHost}
              redirectHost={request.redirectHost}
            />
          </Stack>
        </CardPanel>
      </Card>

      <Text variant="caption" className="text-center text-balance">
        Revoke any time under Connected apps on your account.
      </Text>
    </ConsentFrame>
  );
}
