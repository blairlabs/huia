import { useState } from "react";
import { useAction, useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import { toast } from "sonner";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { isDiscordWebhookUrl } from "@/convex/lib/discordWebhook";
import type { DiscordWebhookEventType } from "@/convex/lib/discordWebhookEvents";
import type { useOrg } from "@/lib/use-org";
import { useAppForm } from "@/components/forms/form";
import { resetIfUnedited, useSyncedForm } from "@/hooks/use-synced-form";
import { OrgSettingsFormCard } from "@/components/dashboard/org-settings-form-card";
import { FormFieldSkeleton } from "@/components/dashboard/skeletons/shared";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format";
import { toastError } from "@/lib/toast";

type Org = NonNullable<ReturnType<typeof useOrg>["org"]>;

type Webhook = FunctionReturnType<typeof api.discordWebhooks.get>;

const webhookSchema = z.object({
  url: z
    .string()
    .trim()
    .refine((value) => value === "" || isDiscordWebhookUrl(value), "Enter a Discord webhook URL"),
  registration: z.boolean(),
  waitlist: z.boolean(),
});

type WebhookDraft = z.input<typeof webhookSchema>;

function webhookDraft(webhook: Webhook | undefined): WebhookDraft {
  return {
    url: webhook?.url ?? "",
    registration: webhook?.enabledEvents.includes("registration.created") ?? false,
    waitlist: webhook?.enabledEvents.includes("waitlist.joined") ?? false,
  };
}

function webhookSignature(webhook: Webhook | undefined): string {
  return `${webhook?.updatedAt ?? 0}::${webhook?.url ?? ""}::${(webhook?.enabledEvents ?? []).join(",")}`;
}

function enabledEventsFor(draft: WebhookDraft): DiscordWebhookEventType[] {
  const kinds: DiscordWebhookEventType[] = [];

  if (draft.registration) kinds.push("registration.created");

  if (draft.waitlist) kinds.push("waitlist.joined");

  return kinds;
}

function DiscordWebhookCardSkeleton() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Discord webhook</CardTitle>
      </CardHeader>
      <CardContent>
        <Stack gap={4}>
          <FormFieldSkeleton />
          <FormFieldSkeleton />
          <FormFieldSkeleton />
        </Stack>
      </CardContent>
    </Card>
  );
}

function DeliveryStatus({ webhook, timeZone }: { webhook: Webhook | undefined; timeZone: string }) {
  if (!webhook) return null;

  if (webhook.lastError) {
    return (
      <Text variant="muted" className="text-destructive">
        {webhook.lastAttemptAt
          ? `Last delivery attempt ${formatDateTime(webhook.lastAttemptAt, timeZone)} failed: ${webhook.lastError}`
          : `Last delivery failed: ${webhook.lastError}`}
      </Text>
    );
  }

  if (webhook.lastSuccessAt) {
    return (
      <Text variant="muted">Last delivered {formatDateTime(webhook.lastSuccessAt, timeZone)}.</Text>
    );
  }

  return null;
}

export function OrgDiscordWebhookCard({ org, isAdmin }: { org: Org; isAdmin: boolean }) {
  const { data: webhook, isPending } = useQuery(
    convexQuery(api.discordWebhooks.get, isAdmin ? {} : "skip"),
  );

  const update = useMutation(api.discordWebhooks.update);
  const sendTest = useAction(api.discordWebhooks.sendTest);
  const [sendingTest, setSendingTest] = useState(false);

  const form = useAppForm({
    defaultValues: webhookDraft(webhook),
    validators: { onSubmit: webhookSchema },
    onSubmit: async ({ value }) => {
      try {
        const parsed = webhookSchema.parse(value);
        await update({
          url: parsed.url,
          enabledEvents: enabledEventsFor(parsed),
        });
        resetIfUnedited(form, value, {
          url: parsed.url,
          registration: parsed.registration,
          waitlist: parsed.waitlist,
        });
        toast.success("Discord webhook saved");
      } catch (err) {
        toastError(err, "Could not save the Discord webhook");
      }
    },
  });

  useSyncedForm(form, webhookSignature(webhook), org._id, () => webhookDraft(webhook));

  // Do not expose an empty draft while the saved settings are still loading:
  // an early edit would keep false switches and saving could disable them.
  if (isAdmin && isPending) return <DiscordWebhookCardSkeleton />;

  async function handleSendTest() {
    setSendingTest(true);

    try {
      await sendTest({});
      toast.success("Test message sent");
    } catch (err) {
      toastError(err, "Could not send the test message");
    } finally {
      setSendingTest(false);
    }
  }

  return (
    <OrgSettingsFormCard
      title="Discord webhook"
      description="Send a Discord message when someone registers or joins a waitlist. Only names and Event details are sent, never emails."
      form={form}
      isAdmin={isAdmin}
      submitLabel="Save Discord webhook"
      requireNonEmpty={[]}
    >
      <form.AppField name="url">
        {(field) => (
          <field.TextField
            id="discord-webhook-url"
            label="Discord webhook URL"
            placeholder="https://discord.com/api/webhooks/…"
            description="Find it in the Discord channel's settings → Integrations → Webhooks. Clearing the field removes the Discord webhook."
            type="url"
            disabled={!isAdmin}
          />
        )}
      </form.AppField>
      <form.AppField name="registration">
        {(field) => (
          <field.SwitchField
            id="webhook-registrations"
            label="Participant registrations"
            description="Post when someone registers for an Event."
            disabled={!isAdmin}
          />
        )}
      </form.AppField>
      <form.AppField name="waitlist">
        {(field) => (
          <field.SwitchField
            id="webhook-waitlist"
            label="Waitlist signups"
            description="Post when someone joins an Event's Waitlist."
            disabled={!isAdmin}
          />
        )}
      </form.AppField>
      <Stack gap={2}>
        <DeliveryStatus webhook={webhook} timeZone={org.timeZone} />
        {isAdmin ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => void handleSendTest()}
            disabled={!webhook?.url || sendingTest}
          >
            {sendingTest ? "Sending…" : "Send test message"}
          </Button>
        ) : null}
      </Stack>
    </OrgSettingsFormCard>
  );
}
