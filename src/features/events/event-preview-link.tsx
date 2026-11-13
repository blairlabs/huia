import { PendingLabel } from "@/components/pending-label";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation } from "convex/react";
import { toast, toastError } from "@/lib/toast";
import { EyeIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Row, Stack } from "@/components/layout";
import { env } from "@/lib/env";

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
      {previewUrl ? (
        <>
          <Input
            size="sm"
            readOnly
            value={previewUrl}
            aria-label="Preview link"
            onFocus={(event) => event.currentTarget.select()}
          />
          <Row gap={2} className="flex-wrap">
            <Button
              size="sm"
              variant="outline"
              render={<Link to={previewUrl} target="_blank" rel="noreferrer" />}
            >
              <EyeIcon size={16} />
              Open preview
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void regenerate()}
              disabled={regenerating}
            >
              <PendingLabel
                pending={regenerating}
                label="Regenerate link"
                pendingLabel="Regenerating…"
              />
            </Button>
          </Row>
        </>
      ) : (
        <Button
          size="sm"
          variant="outline"
          className="w-fit"
          onClick={() => void regenerate()}
          disabled={regenerating}
        >
          <PendingLabel
            pending={regenerating}
            label="Generate preview link"
            pendingLabel="Generating…"
          />
        </Button>
      )}
    </Stack>
  );
}
