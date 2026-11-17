import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useAction, useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { AutoSaveInput, AutoSaveTextarea } from "@/components/settings/auto-save-controls";
import {
  SettingsGroup,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from "@/components/settings/settings-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDateTime } from "@/lib/format";
import { schemaValidator } from "@/lib/schema-validator";
import { toast, toastError } from "@/lib/toast";
import {
  DEFAULT_ALLOWLIST_REFUSAL_MESSAGE,
  allowlistLinkUrlSchema,
  allowlistMessageSchema,
  allowlistUrlSchema,
  type AllowlistVerdict,
} from "@/shared/allowlist";
import { personEmailSchema } from "@/shared/person";

type AllowlistSettingsData = FunctionReturnType<typeof api.allowlist.getSettings>;

const validateUrl = schemaValidator(allowlistUrlSchema);
const validateLinkUrl = schemaValidator(allowlistLinkUrlSchema);
const validateMessage = schemaValidator(allowlistMessageSchema);

const VERDICT_LABELS = {
  allowed: "is on the Allowlist",
  "not-allowed": "isn't on the Allowlist",
} as const;

async function copySecret(secret: string) {
  try {
    await navigator.clipboard.writeText(secret);
    toast.success("Secret copied");
  } catch (err) {
    toastError(err, "Could not copy the secret");
  }
}

function testResultDescription(
  result: { email: string; verdict: AllowlistVerdict } | null,
): string {
  if (result === null) return "Sends one request to your endpoint.";

  if (result.verdict.kind === "error") return `Couldn't check: ${result.verdict.error}`;

  return `${result.email} ${VERDICT_LABELS[result.verdict.kind]}.`;
}

function SecretRow({ hasSecret }: { hasSecret: boolean }) {
  const regenerate = useMutation(api.allowlist.regenerateSecret);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);

  async function generate() {
    setGenerating(true);

    try {
      setRevealed(await regenerate({}));
    } catch (err) {
      toastError(err, "Could not generate the secret");
    } finally {
      setGenerating(false);
    }
  }

  return (
    <>
      <SettingsRow
        label="Secret"
        description="Lectern sends it as a Bearer token. It's shown once, when you generate it."
        control="compact"
      >
        {hasSecret ? (
          <ActionConfirmationDialog
            title="Regenerate the secret?"
            description="The current secret stops working at once. Allowlist-only Events can't accept anyone until your endpoint uses the new one."
            confirmLabel="Regenerate"
            pendingLabel="Regenerating…"
            confirmVariant="destructive"
            errorLabel="Could not regenerate the secret"
            onConfirm={() => regenerate({})}
            onConfirmed={setRevealed}
          >
            <Button variant="outline" size="sm">
              Regenerate
            </Button>
          </ActionConfirmationDialog>
        ) : (
          <Button size="sm" disabled={generating} onClick={() => void generate()}>
            {generating ? "Generating…" : "Generate secret"}
          </Button>
        )}
      </SettingsRow>
      {revealed ? (
        <SettingsRow
          label="New secret"
          htmlFor="allowlist-secret"
          description="Copy it now. It won't be shown again."
          control="block"
        >
          <Row gap={2}>
            <Input
              id="allowlist-secret"
              size="sm"
              readOnly
              value={revealed}
              className="font-mono"
              onFocus={(event) => event.currentTarget.select()}
            />
            <Button size="sm" variant="outline" onClick={() => void copySecret(revealed)}>
              Copy
            </Button>
          </Row>
        </SettingsRow>
      ) : null}
    </>
  );
}

function TestRow() {
  const test = useAction(api.allowlist.test);
  const [email, setEmail] = useState("");
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ email: string; verdict: AllowlistVerdict } | null>(null);

  async function run() {
    const parsed = personEmailSchema.safeParse(email);

    if (!parsed.success) {
      toast.error("Enter a valid email to test");

      return;
    }

    setTesting(true);

    try {
      setResult({ email: parsed.data, verdict: await test({ email: parsed.data }) });
    } catch (err) {
      toastError(err, "Could not test the Allowlist");
    } finally {
      setTesting(false);
    }
  }

  return (
    <SettingsRow
      label="Test with an email"
      htmlFor="allowlist-test-email"
      description={testResultDescription(result)}
    >
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void run();
        }}
      >
        <Input
          id="allowlist-test-email"
          size="sm"
          type="email"
          placeholder="name@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Button type="submit" size="sm" variant="outline" disabled={testing}>
          {testing ? "Testing…" : "Test"}
        </Button>
      </form>
    </SettingsRow>
  );
}

export function AllowlistSettings({
  settings,
  timeZone,
}: {
  settings: AllowlistSettingsData;
  timeZone: string;
}) {
  const update = useMutation(api.allowlist.update);

  return (
    <SettingsPage
      title="Allowlist"
      description="Allowlist-only Events check each verified email against an endpoint your Organisation runs."
    >
      <SettingsSection
        title="Endpoint"
        description={
          <>
            Lectern sends <code>POST {'{ "email": "…" }'}</code> with the secret and expects{" "}
            <code>{'{ "allowed": true | false }'}</code> within 5 seconds.
          </>
        }
      >
        <SettingsGroup>
          <SettingsRow label="URL" htmlFor="allowlist-url">
            <AutoSaveInput
              id="allowlist-url"
              type="url"
              placeholder="https://example.com/api/allowlist"
              value={settings.url ?? ""}
              validate={validateUrl}
              errorLabel="Could not save the Allowlist URL"
              onSave={(url) => update({ url })}
            />
          </SettingsRow>
          <SecretRow hasSecret={settings.hasSecret} />
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection
        title="Not on the Allowlist"
        description="Shown with the email entered when your endpoint says no."
      >
        <SettingsGroup>
          <SettingsRow label="Message" htmlFor="allowlist-message" control="block">
            <AutoSaveTextarea
              id="allowlist-message"
              placeholder={DEFAULT_ALLOWLIST_REFUSAL_MESSAGE}
              value={settings.refusalMessage ?? ""}
              validate={validateMessage}
              errorLabel="Could not save the message"
              onSave={(refusalMessage) => update({ refusalMessage })}
            />
          </SettingsRow>
          <SettingsRow
            label="Link"
            htmlFor="allowlist-link"
            description="Optional, such as a page to join the club."
          >
            <AutoSaveInput
              id="allowlist-link"
              type="url"
              placeholder="https://example.com/join"
              value={settings.refusalLinkUrl ?? ""}
              validate={validateLinkUrl}
              errorLabel="Could not save the link"
              onSave={(refusalLinkUrl) => update({ refusalLinkUrl })}
            />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection title="Check">
        <SettingsGroup>
          <TestRow />
          {settings.lastError === null ? null : (
            <SettingsRow label="Last error" control="block">
              <Stack gap={1}>
                <Text variant="muted" className="font-mono">
                  {settings.lastError}
                </Text>
                {settings.lastErrorAt === null ? null : (
                  <Text variant="caption">{formatDateTime(settings.lastErrorAt, timeZone)}</Text>
                )}
              </Stack>
            </SettingsRow>
          )}
          {settings.notifiesOnCheckFailure ? null : (
            <SettingsRow
              label="Hear when a check fails"
              description="Turn on Allowlist check failed for a Notification."
              control="compact"
            >
              <Button
                size="sm"
                variant="outline"
                render={<Link to="/dashboard/settings/notifications" />}
              >
                Set up
              </Button>
            </SettingsRow>
          )}
        </SettingsGroup>
      </SettingsSection>
    </SettingsPage>
  );
}
