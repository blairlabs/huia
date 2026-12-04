import { Row } from "@/components/layout";
import {
  SettingsGroup,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from "@/components/settings/settings-layout";
import { ConnectedAppsSection } from "@/features/account/connected-apps-section";
import { AllowAiAssistantsSwitch } from "@/features/ai-assistants/allow-ai-assistants-switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { copyText } from "@/lib/clipboard";
import { env } from "@/lib/env";
import { toast } from "@/lib/toast";
import type { useOrg } from "@/lib/use-org";
import { aiAssistantsAllowed, mcpResourceUrl } from "@/shared/mcp";

type Org = NonNullable<ReturnType<typeof useOrg>["org"]>;

async function copyMcpUrl(url: string) {
  if (await copyText(url)) toast.success("URL copied");
  else toast.error("Could not copy the URL");
}

function ConnectAssistantSection({ allowed, mcpUrl }: { allowed: boolean; mcpUrl: string }) {
  return (
    <SettingsSection
      title="Connect an assistant"
      description={
        allowed
          ? "Add this URL as a custom connector in your assistant, then sign in to Huia when it asks."
          : "An admin has turned AI assistants off for this organisation."
      }
    >
      <SettingsGroup>
        <SettingsRow label="MCP server URL" htmlFor="mcp-server-url" control="block">
          <Row gap={2}>
            <Input
              id="mcp-server-url"
              size="sm"
              readOnly
              value={mcpUrl}
              disabled={!allowed}
              className="bg-muted shadow-none before:hidden dark:bg-muted *:data-[slot=input]:text-muted-foreground"
              onFocus={(event) => event.currentTarget.select()}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={!allowed}
              onClick={() => void copyMcpUrl(mcpUrl)}
            >
              Copy
            </Button>
          </Row>
        </SettingsRow>
      </SettingsGroup>
    </SettingsSection>
  );
}

export function AiAssistantsSettings({ org, isAdmin }: { org: Org; isAdmin: boolean }) {
  const allowed = aiAssistantsAllowed(org);
  const mcpUrl = mcpResourceUrl(env.VITE_APP_URL);

  return (
    <SettingsPage
      title="AI assistants"
      description="Connect an AI assistant, such as Grok, Claude or ChatGPT, to work in Huia as you."
      autoSave={false}
    >
      <ConnectAssistantSection allowed={allowed} mcpUrl={mcpUrl} />

      <SettingsSection
        title="Organisation"
        description={isAdmin ? undefined : "Only admins can change organisation settings."}
      >
        <SettingsGroup>
          <SettingsRow
            label="Allow AI assistants"
            htmlFor="allow-ai-assistants"
            description="Let admins and helpers connect an AI assistant, such as Grok, Claude or ChatGPT, that acts as them."
            control="compact"
          >
            <AllowAiAssistantsSwitch
              id="allow-ai-assistants"
              allowed={allowed}
              disabled={!isAdmin}
            />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

      <ConnectedAppsSection timeZone={org.timeZone} assistantsAllowed={allowed} />
    </SettingsPage>
  );
}
