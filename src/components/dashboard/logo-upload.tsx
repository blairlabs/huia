import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { UploadDropzone, type CurrentPreview } from "@/components/ui/upload";
import { Stack } from "@/components/layout";
import { Label } from "@/components/ui/label";
import { toastError } from "@/lib/toast";
import { uploadFileWithWorkflow } from "@/lib/upload-workflow";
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

export function LogoUpload({
  kind,
  orgId,
  currentPreview,
  disabled,
}: {
  kind: OrgImageKind;
  orgId: Id<"organizations">;
  currentPreview?: CurrentPreview | null;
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
  const hasImage = Boolean(currentPreview);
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
      <UploadDropzone
        accept="image/webp,image/png,image/jpeg"
        acceptedLabel="WebP, PNG, or JPEG"
        maxBytes={maxBytes}
        disabled={busy}
        onUpload={handleFiles}
        currentPreview={currentPreview}
        chooseLabel={hasImage ? "Change" : "Upload"}
        onRemove={hasImage ? handleRemove : undefined}
        aria-label={`Upload organisation ${label.toLowerCase()}`}
      />
    </Stack>
  );
}
