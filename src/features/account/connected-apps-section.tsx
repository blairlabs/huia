import { useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import { Row } from "@/components/layout";
import { LineSkeleton } from "@/components/line-skeleton";
import { SettingsGroup, SettingsRow, SettingsSection } from "@/components/settings/settings-layout";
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
    <SettingsRow
      label={
        <Row gap={2} className="flex-wrap">
          <span>{client.name}</span>
          {client.verifiedHost ? null : <Badge variant="warning">Unverified</Badge>}
        </Row>
      }
      description={`${mcpScopeLabel(app.scopes)} · Connected ${formatDateTime(app.grantedAt, timeZone)}`}
      control="compact"
    >
      <ActionConfirmationDialog
        title={`Revoke ${client.name}?`}
        description={`${client.name} loses access at once. To use it again, connect it again from the assistant.`}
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
    </SettingsRow>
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
      <SettingsGroup>
        {apps === undefined ? (
          <div className="px-4 py-3.5">
            <LineSkeleton className="w-48" />
          </div>
        ) : null}
        {apps?.length === 0 ? (
          <Text variant="muted" className="px-4 py-3.5">
            {assistantsAllowed
              ? "No AI assistants are connected."
              : "This organisation doesn't allow AI assistants."}
          </Text>
        ) : null}
        {apps?.map((app) => (
          <ConnectedAppRow key={app.client.clientId} app={app} timeZone={timeZone} />
        ))}
      </SettingsGroup>
    </SettingsSection>
  );
}
