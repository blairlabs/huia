import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { ViewIcon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { env } from "@/lib/env";
import { toastError } from "@/lib/toast";
import { cn } from "@/lib/utils";

export function EventPreviewLink({
  eventId,
  eventSlug,
  previewToken,
}: {
  eventId: Id<"events">;
  eventSlug: string;
  previewToken?: string;
}) {
  const regeneratePreviewToken = useMutation(api.events.regeneratePreviewToken);
  const [regenerating, setRegenerating] = useState(false);

  async function regenerate() {
    setRegenerating(true);

    try {
      await regeneratePreviewToken({ eventId });
      toast.success(previewToken ? "Preview link regenerated" : "Preview link created");
    } catch (err) {
      toastError(err, "Could not generate preview link");
    } finally {
      setRegenerating(false);
    }
  }

  const previewUrl = previewToken
    ? `${env.VITE_APP_URL}/events/${encodeURIComponent(eventSlug)}/preview?token=${encodeURIComponent(previewToken)}`
    : null;

  return (
    <Stack gap={2}>
      <Label>Preview link</Label>
      <Text variant="muted">
        Share this link with anyone who needs to see the Draft before it goes live. Publishing the
        Event turns it off.
      </Text>
      {previewUrl ? (
        <>
          <Input
            readOnly
            value={previewUrl}
            aria-label="Preview link"
            onFocus={(event) => event.currentTarget.select()}
          />
          <Row gap={2} className="flex-wrap">
            <a
              href={previewUrl}
              target="_blank"
              rel="noreferrer"
              className={cn(buttonVariants({ variant: "outline" }))}
            >
              <HugeiconsIcon icon={ViewIcon} size={16} />
              Open preview
            </a>
            <Button variant="outline" onClick={() => void regenerate()} disabled={regenerating}>
              {regenerating ? "Regenerating…" : "Regenerate link"}
            </Button>
          </Row>
        </>
      ) : (
        <Button
          variant="outline"
          className="w-fit"
          onClick={() => void regenerate()}
          disabled={regenerating}
        >
          {regenerating ? "Generating…" : "Generate preview link"}
        </Button>
      )}
    </Stack>
  );
}
