import { CopyTextButton } from "@/components/copy-text-button";
import { Row } from "@/components/layout";
import {
  SettingsGroup,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from "@/components/settings/settings-layout";
import { ConnectedAppsSection } from "@/features/account/connected-apps-section";
import { AllowAiAssistantsSwitch } from "@/features/ai-assistants/allow-ai-assistants-switch";
import { env } from "@/lib/env";
import type { useOrg } from "@/lib/use-org";
import { cn } from "@/lib/utils";
import { aiAssistantsAllowed, mcpResourceUrl } from "@/shared/mcp";

type Org = NonNullable<ReturnType<typeof useOrg>["org"]>;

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
        <div
          aria-disabled={!allowed || undefined}
          className={cn(
            "flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6",
            !allowed && "bg-muted/40 opacity-64",
          )}
        >
          <span className="shrink-0 font-medium text-base/4.5 sm:text-sm/4">MCP server URL</span>
          <Row
            gap={0}
            className="min-h-8 min-w-0 rounded-lg border border-input bg-muted px-2.5 py-1 sm:min-h-7"
          >
            <CopyTextButton
              subject="URL"
              value={mcpUrl}
              disabled={!allowed}
              className="break-all whitespace-normal text-left disabled:opacity-100"
            />
          </Row>
        </div>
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
