import { useMutation } from "convex/react";
import { SparklesIcon } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import { EmptyState } from "@/components/empty-state";
import { EntityAvatar } from "@/components/entity-avatar";
import { Row, Stack } from "@/components/layout";
import { LineSkeleton } from "@/components/line-skeleton";
import { SettingsGroup, SettingsSection } from "@/components/settings/settings-layout";
import { Text } from "@/components/text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import { toast } from "@/lib/toast";
import { mcpScopeLabel } from "@/shared/mcp";

type ConnectedApp = FunctionReturnType<typeof api.oauthGrants.listMine>[number];

function ConnectedAppRow({ app, timeZone }: { app: ConnectedApp; timeZone: string }) {
  const revoke = useMutation(api.oauthGrants.revoke);
  const { client } = app;

  return (
    <Row gap={3} className="justify-between px-4 py-3.5">
      <Row gap={3} className="min-w-0 flex-1">
        <EntityAvatar
          seed={client.clientId}
          name={client.name}
          src={client.iconUrl}
          variant="app"
        />
        <Stack gap={0} className="min-w-0 flex-1 gap-0.5 wrap-anywhere">
          <Row gap={2} className="flex-wrap">
            <span className="font-medium text-base/4.5 sm:text-sm/4">{client.name}</span>
            {client.verifiedHost ? null : <Badge variant="warning">Unverified</Badge>}
          </Row>
          <Text variant="caption">
            {`Connected ${formatDateTime(app.grantedAt, timeZone)} with ${mcpScopeLabel(app.scopes)} access`}
          </Text>
        </Stack>
      </Row>
      <div className="shrink-0">
        <ActionConfirmationDialog
          title={`Revoke ${client.name}?`}
          description={`${client.name} will lose access. To use it again, reconnect it from the assistant.`}
          confirmLabel="Revoke"
          pendingLabel="Revoking…"
          confirmVariant="destructive"
          errorLabel={`Could not revoke ${client.name}`}
          onConfirm={() => revoke({ clientId: client.clientId })}
          onConfirmed={() => toast.success(`Revoked ${client.name}`)}
        >
          <Button variant="outline" size="sm">
            Revoke
          </Button>
        </ActionConfirmationDialog>
      </div>
    </Row>
  );
}

export function ConnectedAppsSection({
  timeZone,
  assistantsAllowed,
}: {
  timeZone: string;
  assistantsAllowed: boolean;
}) {
  const { data: apps } = useQuery(convexQuery(api.oauthGrants.listMine, {}));

  return (
    <SettingsSection
      title="Connected apps"
      description="AI assistants you've allowed to act as you. Each can do only what your role and the access you allowed let it."
    >
      {apps?.length === 0 ? (
        <EmptyState
          bordered
          icon={SparklesIcon}
          title={assistantsAllowed ? "No connected apps" : "AI assistants are off"}
          description={
            assistantsAllowed
              ? "Apps you connect with the MCP server URL appear here."
              : "This organisation doesn't allow AI assistants."
          }
        />
      ) : (
        <SettingsGroup>
          {apps === undefined ? (
            <div className="px-4 py-3.5">
              <LineSkeleton className="w-48" />
            </div>
          ) : null}
          {apps?.map((app) => (
            <ConnectedAppRow key={app.client.clientId} app={app} timeZone={timeZone} />
          ))}
        </SettingsGroup>
      )}
    </SettingsSection>
  );
}
