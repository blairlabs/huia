import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { UploadButton } from "@/components/ui/upload";
import { Row, Stack } from "@/components/layout";
import { Label } from "@/components/ui/label";
import { EntityAvatar } from "@/components/entity-avatar";
import { toastError } from "@/lib/toast";
import { uploadFileWithWorkflow } from "@/lib/upload-workflow";
import { Text } from "@/components/text";
import { resizeImage } from "@/lib/resize-image";

type OrgImageKind = "icon" | "logo";

const ICON_SOURCE_MAX_BYTES = 5 * 1024 * 1024;
const LOGO_MAX_BYTES = 4 * 1024 * 1024;

async function iconFileForUpload(file: File): Promise<File> {
  const resized = await resizeImage(file);
  const stem = file.name.replace(/\.[^.]*$/, "") || "icon";
  const extension = resized.type === "image/png" ? "png" : "webp";
  return new File([resized], `${stem}.${extension}`, {
    type: resized.type,
    lastModified: Date.now(),
  });
}

function ImagePreview({
  kind,
  uploading,
  seed,
  name,
  src,
}: {
  kind: OrgImageKind;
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
  if (kind === "icon") {
    return <EntityAvatar seed={seed} name={name} src={src} className="size-16" />;
  }
  if (!src) {
    return (
      <span className="flex size-full items-center justify-center text-xs text-muted-foreground">
        No logo
      </span>
    );
  }
  return <img src={src} alt={`${name} logo`} className="size-full object-contain" />;
}

export function LogoUpload({
  kind,
  orgId,
  currentUrl,
  orgName,
  orgSeed,
  disabled,
}: {
  kind: OrgImageKind;
  orgId: Id<"organizations">;
  currentUrl?: string | null;
  orgName: string;
  orgSeed: string;
  disabled?: boolean;
}) {
  const [removing, setRemoving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const generateUploadUrl = useMutation(api.organizations.generateBrandingUploadUrl);
  const registerBrandingStorage = useMutation(api.organizations.registerBrandingStorage);
  const updateBranding = useMutation(api.organizations.updateBranding);
  const cleanupUpload = useMutation(api.organizations.cleanupBrandingUpload);
  const removeIcon = useMutation(api.organizations.removeIcon);
  const removeLogo = useMutation(api.organizations.removeLogo);
  const hasImage = Boolean(currentUrl);
  const busy = disabled || removing || uploading;
  const label = kind === "icon" ? "Icon" : "Logo";
  const maxBytes = kind === "icon" ? ICON_SOURCE_MAX_BYTES : LOGO_MAX_BYTES;

  async function handleFiles(files: File[]) {
    const file = files[0];
    if (!file) return;
    setUploading(true);
    try {
      const uploadFile = kind === "icon" ? await iconFileForUpload(file) : file;
      await uploadFileWithWorkflow(uploadFile, {
        prepare: async () => {
          const upload = await generateUploadUrl({ orgId, field: kind });
          return { uploadUrl: upload.uploadUrl, context: upload };
        },
        commit: async ({ storageId, context }) => {
          await registerBrandingStorage({
            orgId,
            uploadId: context.uploadId,
            field: kind,
            storageId,
          });
          await updateBranding({
            orgId,
            ...(kind === "icon" ? { iconStorageId: storageId } : { logoStorageId: storageId }),
          });
        },
        cleanup: ({ storageId }) => cleanupUpload({ orgId, storageId }),
      });
      toast.success(`${label} updated`);
    } catch (err) {
      toastError(err, `Could not upload ${label.toLowerCase()}`);
    } finally {
      setUploading(false);
    }
  }

  async function handleRemove() {
    setRemoving(true);
    try {
      if (kind === "icon") await removeIcon({ orgId });
      else await removeLogo({ orgId });
      toast.success(`${label} removed`);
    } catch (err) {
      toastError(err, `Could not remove ${label.toLowerCase()}`);
    } finally {
      setRemoving(false);
    }
  }

  return (
    <Stack gap={2}>
      <Label>{label}</Label>
      <Row gap={4} className="items-center">
        <div
          className={
            kind === "icon"
              ? "relative size-16 shrink-0 overflow-hidden rounded-full"
              : "relative h-16 w-36 shrink-0 overflow-hidden rounded-lg border border-border p-2"
          }
        >
          <ImagePreview
            kind={kind}
            uploading={removing || uploading}
            seed={orgSeed}
            name={orgName}
            src={currentUrl}
          />
        </div>
        <Stack gap={2}>
          <Row gap={2}>
            <UploadButton
              accept="image/webp,image/png,image/jpeg"
              acceptedLabel="WebP, PNG, or JPEG"
              maxBytes={maxBytes}
              disabled={busy}
              onUpload={handleFiles}
              aria-label={`Upload organisation ${label.toLowerCase()}`}
            >
              {hasImage ? "Change" : "Upload"}
            </UploadButton>
            {hasImage ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={handleRemove}
                type="button"
              >
                Remove
              </Button>
            ) : null}
          </Row>
          <Text variant="muted">
            WebP, PNG, or JPEG. Max {kind === "icon" ? "5 MiB source" : "4 MiB"}.
          </Text>
        </Stack>
      </Row>
    </Stack>
  );
}
