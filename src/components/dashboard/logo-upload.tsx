import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Row, Stack } from "@/components/layout";
import { Label } from "@/components/ui/label";
import { EntityAvatar } from "@/components/entity-avatar";
import { toastError } from "@/lib/toast";
import { uploadLogo } from "@/lib/upload-logo";

function LogoPreview({
  uploading,
  seed,
  name,
  src,
}: {
  uploading: boolean;
  seed: string;
  name: string;
  src?: string | null;
}) {
  if (uploading) {
    return (
      <span className="flex size-full items-center justify-center bg-muted">
        <Spinner />
      </span>
    );
  }
  return <EntityAvatar seed={seed} name={name} src={src} className="size-16 rounded-lg" />;
}

export function LogoUpload({
  orgId,
  currentLogoUrl,
  orgName,
  orgSeed,
  disabled,
}: {
  orgId: Id<"organizations">;
  currentLogoUrl?: string | null;
  orgName: string;
  orgSeed: string;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const generateUploadUrl = useMutation(api.organizations.generateLogoUploadUrl);
  const updateBranding = useMutation(api.organizations.updateBranding);
  const removeLogo = useMutation(api.organizations.removeLogo);
  const hasLogo = Boolean(currentLogoUrl);
  const busy = disabled || uploading;

  async function handleFile(file: File) {
    setUploading(true);
    try {
      await uploadLogo(file, () => generateUploadUrl({ orgId }), updateBranding, orgId);
      toast.success("Logo updated");
    } catch (err) {
      toastError(err, "Could not upload logo");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function handleRemove() {
    try {
      await removeLogo({ orgId });
      toast.success("Logo removed");
    } catch (err) {
      toastError(err, "Could not remove logo");
    }
  }

  return (
    <Stack gap={2}>
      <Label>Logo</Label>
      <Row gap={4} className="items-center">
        <div className="relative size-16 shrink-0 overflow-hidden rounded-lg">
          <LogoPreview uploading={uploading} seed={orgSeed} name={orgName} src={currentLogoUrl} />
        </div>
        <Row gap={2}>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            {hasLogo ? "Change" : "Upload"}
          </Button>
          {hasLogo ? (
            <Button variant="ghost" size="sm" disabled={busy} onClick={handleRemove}>
              Remove
            </Button>
          ) : null}
        </Row>
        <input
          ref={inputRef}
          type="file"
          aria-label="Upload organisation logo"
          accept="image/webp,image/png,image/jpeg"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
          }}
        />
      </Row>
    </Stack>
  );
}
